import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildChangeSet } from '../src/diff.js';
import { contentHash, type Manifest, type ManifestEntry } from '../src/manifest.js';
import type { DiskFile } from '../src/files.js';

function entry(over: Partial<ManifestEntry> & { id: string; relPath: string; hash: string }): ManifestEntry {
  return { path: '', title: 'Note', updated_at: 1000, rev: 1, deleted: 0, ...over };
}

function manifest(entries: ManifestEntry[]): Manifest {
  return {
    version: 1,
    server: 'http://x',
    cursor: 0,
    hlc: 0,
    notes: Object.fromEntries(entries.map((e) => [e.id, e])),
  };
}

function file(over: Partial<DiskFile> & { relPath: string; content: string }): DiskFile {
  return { path: '', title: 'Note', hash: contentHash(over.content), ...over };
}

// deterministic timestamps so assertions are stable
const seq = () => {
  let n = 5000;
  return () => ++n;
};

test('new: untracked file becomes a new note with a fresh id', () => {
  const changes = buildChangeSet(manifest([]), [file({ relPath: 'a.md', title: 'a', content: 'hello' })], {
    nextTs: seq(),
    newId: () => 'gen-id',
  });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'new');
  assert.equal(changes[0].change.id, 'gen-id');
  assert.equal(changes[0].change.rev, 1);
  assert.equal(changes[0].change.deleted, 0);
});

test('edit: same relPath, changed content → edit keeping id and server path/title', () => {
  const m = manifest([entry({ id: 'n1', relPath: 'docs/A.md', path: 'docs', title: 'A', hash: contentHash('old'), rev: 3 })]);
  const changes = buildChangeSet(m, [file({ relPath: 'docs/A.md', path: 'docs', title: 'A', content: 'new' })], {
    nextTs: seq(),
  });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'edit');
  assert.equal(changes[0].change.id, 'n1');
  assert.equal(changes[0].change.path, 'docs');
  assert.equal(changes[0].change.content, 'new');
  assert.equal(changes[0].change.rev, 4);
});

test('unchanged: identical hash produces no change', () => {
  const m = manifest([entry({ id: 'n1', relPath: 'A.md', title: 'A', hash: contentHash('same') })]);
  const changes = buildChangeSet(m, [file({ relPath: 'A.md', title: 'A', content: 'same' })], { nextTs: seq() });
  assert.equal(changes.length, 0);
});

test('delete: tracked note whose file is gone → tombstone', () => {
  const m = manifest([entry({ id: 'n1', relPath: 'A.md', title: 'A', hash: contentHash('x'), rev: 2 })]);
  const changes = buildChangeSet(m, [], { nextTs: seq() });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'delete');
  assert.equal(changes[0].change.id, 'n1');
  assert.equal(changes[0].change.deleted, 1);
  assert.equal(changes[0].change.content, '');
  assert.equal(changes[0].relPath, null);
});

test('move: file relocated with identical content keeps its id, updates path/title', () => {
  const m = manifest([entry({ id: 'n1', relPath: 'A.md', title: 'A', hash: contentHash('body'), rev: 1 })]);
  const changes = buildChangeSet(
    m,
    [file({ relPath: 'archive/B.md', path: 'archive', title: 'B', content: 'body' })],
    { nextTs: seq(), newId: () => 'should-not-be-used' }
  );
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'move');
  assert.equal(changes[0].change.id, 'n1');
  assert.equal(changes[0].change.path, 'archive');
  assert.equal(changes[0].change.title, 'B');
  assert.equal(changes[0].relPath, 'archive/B.md');
});

test('rename+edit degrades to delete + new (content hash no longer matches)', () => {
  const m = manifest([entry({ id: 'n1', relPath: 'A.md', title: 'A', hash: contentHash('body'), rev: 1 })]);
  const changes = buildChangeSet(m, [file({ relPath: 'B.md', title: 'B', content: 'body edited' })], {
    nextTs: seq(),
    newId: () => 'new-id',
  });
  const kinds = changes.map((c) => c.kind).sort();
  assert.deepEqual(kinds, ['delete', 'new']);
});
