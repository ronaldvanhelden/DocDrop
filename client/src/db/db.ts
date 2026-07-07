import Dexie, { type EntityTable } from 'dexie';
import type { Note } from '@docdrop/shared';

/** Local-only fields added to the shared Note shape. */
export interface LocalNote extends Note {
  /** 1 = has local edits not yet accepted by the server. */
  dirty: 0 | 1;
}

export interface SyncStateRow {
  key: string;
  value: number;
}

export const db = new Dexie('docdrop') as Dexie & {
  notes: EntityTable<LocalNote, 'id'>;
  syncState: EntityTable<SyncStateRow, 'key'>;
};

db.version(1).stores({
  notes: 'id, title, path, updated_at, dirty',
  syncState: 'key',
});
