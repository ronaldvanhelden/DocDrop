import type { PullResponse, PushChange, PushResponse, ServerNote } from '@docdrop/shared';
import { incomingWins } from '@docdrop/shared';
import { db, type LocalNote } from '../db/db';
import { hlcObserve } from './hlc';
import { getAuthHeaders, isAuthConfigured, getAccount } from '../auth/msal';
import { useUiStore } from '../app/store';
import { pushSyncToast } from '../components/SyncToasts';

const CURSOR_KEY = 'cursor';
const SYNC_INTERVAL_MS = 15_000;
const PULL_LIMIT = 200;

let syncing = false;

export function startSyncEngine(): () => void {
  const onOnline = () => void sync();
  window.addEventListener('online', onOnline);
  const interval = setInterval(() => void sync(), SYNC_INTERVAL_MS);
  void sync();
  return () => {
    window.removeEventListener('online', onOnline);
    clearInterval(interval);
  };
}

export async function sync(): Promise<void> {
  if (syncing) return;
  const setStatus = useUiStore.getState().setSyncStatus;

  if (!navigator.onLine) {
    setStatus('offline');
    return;
  }
  const headers = await getAuthHeaders();
  if (!headers) {
    setStatus(isAuthConfigured() && !getAccount() ? 'unauthenticated' : 'offline');
    return;
  }

  syncing = true;
  setStatus('syncing');
  try {
    await pushDirty(headers);
    await pullChanges(headers);
    setStatus('idle');
  } catch (err) {
    setStatus('error', err instanceof Error ? err.message : String(err));
  } finally {
    syncing = false;
  }
}

async function pushDirty(headers: Record<string, string>): Promise<void> {
  const dirty = await db.notes.where('dirty').equals(1).toArray();
  if (dirty.length === 0) return;

  const changes: PushChange[] = dirty.map(({ dirty: _d, updated_by: _u, ...note }) => note);
  const res = await fetch('/api/sync/push', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ changes }),
  });
  if (!res.ok) throw new Error(`push failed: ${res.status}`);
  const { results } = (await res.json()) as PushResponse;

  const pushed = new Map(dirty.map((n) => [n.id, n.updated_at]));
  await db.transaction('rw', db.notes, async () => {
    for (const r of results) {
      const local = await db.notes.get(r.id);
      if (!local) continue;
      if (r.status === 'applied') {
        // clear dirty only if the note wasn't re-edited while the push was in flight
        if (local.updated_at === pushed.get(r.id)) {
          await db.notes.update(r.id, { dirty: 0, updated_at: r.updated_at });
        }
      } else {
        // we lost LWW — adopt the server's winning copy
        hlcObserve(r.current.updated_at);
        if (local.updated_at === pushed.get(r.id)) {
          await applyRemote(r.current, local);
          notifyLostEdit(local, r.current);
        }
        // if re-edited meanwhile, keep the newer local copy; next push decides
      }
    }
  });
}

async function pullChanges(headers: Record<string, string>): Promise<void> {
  let hasMore = true;
  while (hasMore) {
    const cursor = (await db.syncState.get(CURSOR_KEY))?.value ?? 0;
    const res = await fetch(`/api/sync/pull?since=${cursor}&limit=${PULL_LIMIT}`, { headers });
    if (!res.ok) throw new Error(`pull failed: ${res.status}`);
    const data = (await res.json()) as PullResponse;

    await db.transaction('rw', db.notes, db.syncState, async () => {
      for (const remote of data.changes) {
        hlcObserve(remote.updated_at);
        const local = await db.notes.get(remote.id);
        if (!local) {
          if (!remote.deleted) await applyRemote(remote, undefined);
          continue;
        }
        if (!incomingWins(remote, local)) continue; // our copy is newer (e.g. dirty local edit)
        const hadDirtyEdit = local.dirty === 1;
        await applyRemote(remote, local);
        if (hadDirtyEdit) notifyLostEdit(local, remote);
      }
      await db.syncState.put({ key: CURSOR_KEY, value: data.cursor });
    });
    hasMore = data.hasMore;
  }
}

async function applyRemote(remote: ServerNote, _local: LocalNote | undefined): Promise<void> {
  const { server_seq: _seq, ...note } = remote;
  await db.notes.put({ ...note, dirty: 0 });
}

function notifyLostEdit(local: LocalNote, winner: ServerNote): void {
  const title = winner.deleted ? local.title : winner.title;
  pushSyncToast(
    winner.deleted
      ? `"${title}" was deleted elsewhere — your older offline edit was discarded.`
      : `"${title}" was updated by someone else — your older offline edit was replaced.`
  );
}
