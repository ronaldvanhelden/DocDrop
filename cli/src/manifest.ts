import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const MANIFEST_NAME = '.docdrop-sync.json';

/** Per-note sync state persisted on disk next to the markdown files. */
export interface ManifestEntry {
  id: string;
  /** Server folder path ('' = root). Preserved verbatim to survive lossy filename sanitization. */
  path: string;
  title: string;
  /** Directory-relative POSIX path of the `.md` file. */
  relPath: string;
  updated_at: number;
  rev: number;
  deleted: 0 | 1;
  /** sha-256 of the content as last synced — the sole signal that a file was locally edited. */
  hash: string;
}

export interface Manifest {
  version: number;
  server: string;
  /** Highest pull server_seq applied so far. */
  cursor: number;
  /** Persisted monotonic clock, so offline edits time-stamp ahead of the last server state seen. */
  hlc: number;
  notes: Record<string, ManifestEntry>;
}

export function emptyManifest(server: string): Manifest {
  return { version: 1, server, cursor: 0, hlc: 0, notes: {} };
}

export function contentHash(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export async function loadManifest(dir: string): Promise<Manifest | null> {
  try {
    return JSON.parse(await readFile(join(dir, MANIFEST_NAME), 'utf8')) as Manifest;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export async function saveManifest(dir: string, manifest: Manifest): Promise<void> {
  await writeFile(join(dir, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + '\n');
}
