/** A note as stored on both client (Dexie) and server (SQLite). */
export interface Note {
  id: string;
  /** Folder path, '' for root, e.g. 'projects/alpha'. No leading/trailing slashes. */
  path: string;
  title: string;
  content: string;
  /** HLC-lite timestamp in ms — the LWW key. */
  updated_at: number;
  /** Entra oid of the last writer ('' before first sync). */
  updated_by: string;
  /** Tombstone flag: 1 = deleted. */
  deleted: 0 | 1;
  /** Per-note edit counter, for debugging — not the LWW key. */
  rev: number;
}

/** A note row as returned by the server (includes the sync cursor position). */
export interface ServerNote extends Note {
  server_seq: number;
}

/** Change sent from client to server. updated_by is ignored server-side (taken from the token). */
export type PushChange = Omit<Note, 'updated_by'>;

export interface PushRequest {
  changes: PushChange[];
}

export type PushResult =
  | { id: string; status: 'applied'; server_seq: number; updated_at: number }
  | { id: string; status: 'stale'; current: ServerNote };

export interface PushResponse {
  results: PushResult[];
}

export interface PullResponse {
  changes: ServerNote[];
  /** New cursor = highest server_seq in this batch (or the request's `since` if empty). */
  cursor: number;
  hasMore: boolean;
  serverTime: number;
}

export interface SearchResult {
  id: string;
  title: string;
  path: string;
  snippet: string;
}

export interface AppConfig {
  auth: { tenantId: string; clientId: string } | null;
}

/** A Personal Access Token as listed for the owning user; the secret is never returned here. */
export interface PatMeta {
  id: string;
  label: string;
  created_at: number;
  last_used_at: number | null;
}

/** Response to creating a PAT — includes the plaintext token exactly once. */
export interface CreatePatResponse extends PatMeta {
  token: string;
}
