/**
 * The single last-write-wins rule, used identically by client and server.
 * Higher updated_at wins; on an exact tie, higher updated_by wins (deterministic
 * on every replica). Tombstones participate like any other write.
 */
export interface LwwStamp {
  updated_at: number;
  updated_by: string;
}

export function incomingWins(incoming: LwwStamp, existing: LwwStamp): boolean {
  if (incoming.updated_at !== existing.updated_at) {
    return incoming.updated_at > existing.updated_at;
  }
  return incoming.updated_by > existing.updated_by;
}

/** Max future skew the server tolerates before clamping a client timestamp. */
export const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000;
