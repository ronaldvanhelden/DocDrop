import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PushChange } from '@docdrop/shared';
import { MAX_FUTURE_SKEW_MS } from '@docdrop/shared';
import { openDb } from '../src/db.js';
import { NotesStore } from '../src/notesStore.js';
import { buildServer } from '../src/app.js';
import { loadConfig } from '../src/config.js';

function makeStore(): NotesStore {
  return new NotesStore(openDb(':memory:'));
}

function change(overrides: Partial<PushChange> & { id: string }): PushChange {
  return {
    path: '',
    title: 'Note',
    content: 'hello',
    updated_at: 1000,
    deleted: 0,
    rev: 1,
    ...overrides,
  };
}

test('applies a new note and assigns increasing server_seq', () => {
  const store = makeStore();
  const results = store.applyChanges([change({ id: 'a' }), change({ id: 'b' })], 'alice');
  assert.deepEqual(
    results.map((r) => r.status),
    ['applied', 'applied']
  );
  const seqs = results.map((r) => (r.status === 'applied' ? r.server_seq : -1));
  assert.ok(seqs[1] > seqs[0]);
});

test('LWW: later timestamp wins regardless of arrival order', () => {
  const store = makeStore();
  store.applyChanges([change({ id: 'a', content: 'late', updated_at: 2000 })], 'bob');
  const results = store.applyChanges([change({ id: 'a', content: 'early', updated_at: 1000 })], 'alice');
  assert.equal(results[0].status, 'stale');
  assert.equal(results[0].status === 'stale' && results[0].current.content, 'late');
  assert.equal(results[0].status === 'stale' && results[0].current.updated_by, 'bob');
});

test('LWW: equal timestamps tie-break deterministically on user id', () => {
  const store = makeStore();
  store.applyChanges([change({ id: 'a', content: 'from-alice' })], 'alice');
  const bobWins = store.applyChanges([change({ id: 'a', content: 'from-bob' })], 'bob');
  assert.equal(bobWins[0].status, 'applied'); // 'bob' > 'alice'
  const aliceLoses = store.applyChanges([change({ id: 'a', content: 'alice-again' })], 'alice');
  assert.equal(aliceLoses[0].status, 'stale');
});

test('tombstone: delete wins over an earlier edit', () => {
  const store = makeStore();
  store.applyChanges([change({ id: 'a', content: 'v1', updated_at: 1000 })], 'alice');
  store.applyChanges([change({ id: 'a', deleted: 1, content: '', updated_at: 2000 })], 'bob');
  const late = store.applyChanges([change({ id: 'a', content: 'v2', updated_at: 1500 })], 'alice');
  assert.equal(late[0].status, 'stale');
  assert.equal(late[0].status === 'stale' && late[0].current.deleted, 1);
});

test('tombstone: a later edit resurrects a deleted note', () => {
  const store = makeStore();
  store.applyChanges([change({ id: 'a', deleted: 1, content: '', updated_at: 2000 })], 'bob');
  const res = store.applyChanges([change({ id: 'a', content: 'back', updated_at: 3000 })], 'alice');
  assert.equal(res[0].status, 'applied');
  const pulled = store.pull(0, 10);
  const note = pulled.changes.find((n) => n.id === 'a')!;
  assert.equal(note.deleted, 0);
  assert.equal(note.content, 'back');
});

test('pull: cursor pagination returns every change exactly once, re-edits move to the end', () => {
  const store = makeStore();
  store.applyChanges(
    Array.from({ length: 5 }, (_, i) => change({ id: `n${i}`, updated_at: 1000 + i })),
    'alice'
  );
  // re-edit the first note: it must reappear after the cursor
  store.applyChanges([change({ id: 'n0', content: 'edited', updated_at: 9000 })], 'alice');

  const seen = new Map<string, string>();
  let cursor = 0;
  let hasMore = true;
  while (hasMore) {
    const page = store.pull(cursor, 2);
    for (const n of page.changes) seen.set(n.id, n.content);
    cursor = page.cursor;
    hasMore = page.hasMore;
  }
  assert.equal(seen.size, 5);
  assert.equal(seen.get('n0'), 'edited');
});

test('clamps timestamps far in the future to server time + skew budget', () => {
  const store = makeStore();
  const now = 1_000_000;
  const res = store.applyChanges(
    [change({ id: 'a', updated_at: now + MAX_FUTURE_SKEW_MS * 100 })],
    'alice',
    now
  );
  assert.equal(res[0].status, 'applied');
  assert.equal(res[0].status === 'applied' && res[0].updated_at, now + MAX_FUTURE_SKEW_MS);
});

test('delete clears content to keep tombstones small', () => {
  const store = makeStore();
  store.applyChanges([change({ id: 'a', content: 'big text', updated_at: 1000 })], 'alice');
  store.applyChanges([change({ id: 'a', deleted: 1, content: 'ignored', updated_at: 2000 })], 'alice');
  const note = store.pull(0, 10).changes.find((n) => n.id === 'a')!;
  assert.equal(note.content, '');
});

test('search: FTS matches content and excludes deleted notes', () => {
  const store = makeStore();
  store.applyChanges(
    [
      change({ id: 'a', title: 'Kubernetes', content: 'pods and #infra clusters', updated_at: 1000 }),
      change({ id: 'b', title: 'Groceries', content: 'apples', updated_at: 1000 }),
    ],
    'alice'
  );
  assert.equal(store.search('cluster').length, 1);
  assert.equal(store.search('cluster')[0].id, 'a');
  store.applyChanges([change({ id: 'a', deleted: 1, content: '', updated_at: 2000 })], 'alice');
  assert.equal(store.search('cluster').length, 0);
});

test('HTTP: push/pull round-trip with AUTH_DISABLED, 401 without identity', async () => {
  const app = await buildServer(
    loadConfig({ DB_PATH: ':memory:', AUTH_DISABLED: 'true', CLIENT_DIST: '/nonexistent' } as NodeJS.ProcessEnv)
  );

  const noAuth = await app.inject({ method: 'GET', url: '/api/sync/pull?since=0' });
  assert.equal(noAuth.statusCode, 401);

  const push = await app.inject({
    method: 'POST',
    url: '/api/sync/push',
    headers: { 'x-debug-user': 'alice', 'content-type': 'application/json' },
    payload: { changes: [change({ id: 'a', content: 'via http' })] },
  });
  assert.equal(push.statusCode, 200);
  assert.equal(push.json().results[0].status, 'applied');

  const pull = await app.inject({
    method: 'GET',
    url: '/api/sync/pull?since=0',
    headers: { 'x-debug-user': 'bob' },
  });
  assert.equal(pull.statusCode, 200);
  assert.equal(pull.json().changes.length, 1);
  assert.equal(pull.json().changes[0].updated_by, 'alice');

  await app.close();
});
