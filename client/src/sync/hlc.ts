import { db } from '../db/db';

/**
 * Hybrid-logical-clock-lite: timestamps never go backwards locally and jump
 * ahead of any remote timestamp we've observed, so "last edit wins" behaves
 * intuitively even with moderate wall-clock skew between devices.
 */
const HLC_KEY = 'hlc';
let last = 0;
let loaded = false;

export async function initHlc(): Promise<void> {
  const row = await db.syncState.get(HLC_KEY);
  last = Math.max(last, row?.value ?? 0);
  loaded = true;
}

export function hlcNow(): number {
  last = Math.max(Date.now(), last + 1);
  if (loaded) void db.syncState.put({ key: HLC_KEY, value: last });
  return last;
}

export function hlcObserve(remoteTs: number): void {
  if (remoteTs > last) {
    last = remoteTs;
    if (loaded) void db.syncState.put({ key: HLC_KEY, value: last });
  }
}
