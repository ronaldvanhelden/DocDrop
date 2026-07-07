import type { PushChange, PushResult, ServerNote, SearchResult } from '@docdrop/shared';
import { incomingWins, MAX_FUTURE_SKEW_MS, extractTags } from '@docdrop/shared';
import type { Db } from './db.js';

export class NotesStore {
  constructor(private db: Db) {}

  private nextSeq(): number {
    const row = this.db
      .prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'seq' RETURNING value")
      .get() as { value: string };
    return Number(row.value);
  }

  /** Apply a push batch atomically; every accepted write gets a fresh server_seq. */
  applyChanges(changes: PushChange[], userId: string, now = Date.now()): PushResult[] {
    const get = this.db.prepare('SELECT * FROM notes WHERE id = ?');
    const upsert = this.db.prepare(`
      INSERT INTO notes (id, path, title, content, updated_at, updated_by, deleted, rev, server_seq)
      VALUES (@id, @path, @title, @content, @updated_at, @updated_by, @deleted, @rev, @server_seq)
      ON CONFLICT(id) DO UPDATE SET
        path = excluded.path, title = excluded.title, content = excluded.content,
        updated_at = excluded.updated_at, updated_by = excluded.updated_by,
        deleted = excluded.deleted, rev = excluded.rev, server_seq = excluded.server_seq
    `);
    const ftsDelete = this.db.prepare('DELETE FROM notes_fts WHERE id = ?');
    const ftsInsert = this.db.prepare('INSERT INTO notes_fts (id, title, content, tags) VALUES (?, ?, ?, ?)');

    const txn = this.db.transaction((batch: PushChange[]): PushResult[] => {
      const results: PushResult[] = [];
      for (const change of batch) {
        // clamp timestamps from clients with wildly wrong clocks
        const updatedAt = Math.min(change.updated_at, now + MAX_FUTURE_SKEW_MS);
        const existing = get.get(change.id) as ServerNote | undefined;
        const incoming = { updated_at: updatedAt, updated_by: userId };

        if (existing && !incomingWins(incoming, existing)) {
          results.push({ id: change.id, status: 'stale', current: existing });
          continue;
        }

        const seq = this.nextSeq();
        const note = {
          id: change.id,
          path: change.path,
          title: change.title,
          content: change.deleted ? '' : change.content,
          updated_at: updatedAt,
          updated_by: userId,
          deleted: change.deleted ? 1 : 0,
          rev: Math.max(change.rev, (existing?.rev ?? 0) + 1),
          server_seq: seq,
        };
        upsert.run(note);
        ftsDelete.run(note.id);
        if (!note.deleted) {
          ftsInsert.run(note.id, note.title, note.content, extractTags(note.content).join(' '));
        }
        results.push({ id: change.id, status: 'applied', server_seq: seq, updated_at: updatedAt });
      }
      return results;
    });
    return txn(changes);
  }

  pull(since: number, limit: number): { changes: ServerNote[]; cursor: number; hasMore: boolean } {
    const rows = this.db
      .prepare('SELECT * FROM notes WHERE server_seq > ? ORDER BY server_seq LIMIT ?')
      .all(since, limit + 1) as ServerNote[];
    const hasMore = rows.length > limit;
    const changes = hasMore ? rows.slice(0, limit) : rows;
    const cursor = changes.length > 0 ? changes[changes.length - 1].server_seq : since;
    return { changes, cursor, hasMore };
  }

  search(query: string, limit = 30): SearchResult[] {
    // quote each term to keep FTS5 syntax characters from breaking the query
    const match = query
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => `"${t.replaceAll('"', '""')}"*`)
      .join(' ');
    if (!match) return [];
    return this.db
      .prepare(
        `SELECT id, title,
                snippet(notes_fts, 2, '<b>', '</b>', '…', 12) AS snippet,
                (SELECT path FROM notes WHERE notes.id = notes_fts.id) AS path
         FROM notes_fts WHERE notes_fts MATCH ? ORDER BY bm25(notes_fts) LIMIT ?`
      )
      .all(match, limit) as SearchResult[];
  }
}
