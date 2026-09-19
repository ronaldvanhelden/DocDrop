import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PatMeta } from '@docdrop/shared';
import type { Db } from './db.js';

/** Prefix on every PAT string; lets the auth hook tell a PAT from an Entra JWT (which starts `eyJ`). */
export const PAT_PREFIX = 'ddp_';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Personal Access Tokens. The plaintext token is returned only from create();
 * everything else works off the stored sha-256 hash. A PAT resolves to the
 * user_id it was minted for, which becomes req.userId — slotting straight into
 * the existing single-string identity model.
 */
export class PatStore {
  constructor(private db: Db) {}

  create(userId: string, label = '', now = Date.now()): { id: string; token: string } {
    const id = randomUUID();
    const token = PAT_PREFIX + randomBytes(32).toString('base64url');
    this.db
      .prepare('INSERT INTO pats (id, token_hash, user_id, label, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, hashToken(token), userId, label, now);
    return { id, token };
  }

  /** Resolve a token to its user id, touching last_used_at. Returns null for unknown/revoked tokens. */
  verify(token: string, now = Date.now()): string | null {
    const row = this.db.prepare('SELECT id, user_id FROM pats WHERE token_hash = ?').get(hashToken(token)) as
      | { id: string; user_id: string }
      | undefined;
    if (!row) return null;
    this.db.prepare('UPDATE pats SET last_used_at = ? WHERE id = ?').run(now, row.id);
    return row.user_id;
  }

  list(userId: string): PatMeta[] {
    return this.db
      .prepare('SELECT id, label, created_at, last_used_at FROM pats WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as PatMeta[];
  }

  /** Revoke by id, scoped to the owner. Returns false if it did not exist or belongs to someone else. */
  revoke(id: string, userId: string): boolean {
    return this.db.prepare('DELETE FROM pats WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
  }
}
