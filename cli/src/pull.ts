import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DocDropClient } from './api.js';
import { applyRemoteToDisk } from './disk.js';
import { makeHlc } from './hlc.js';
import { contentHash, emptyManifest, loadManifest, MANIFEST_NAME, saveManifest, type Manifest } from './manifest.js';

export interface PullOptions {
  limit?: number;
  force?: boolean;
}

/** Un-pushed local changes that pull would otherwise clobber. */
async function findLocalChanges(dir: string, manifest: Manifest): Promise<string[]> {
  const dirty: string[] = [];
  for (const entry of Object.values(manifest.notes)) {
    if (entry.deleted === 1) continue;
    try {
      const content = await readFile(join(dir, entry.relPath), 'utf8');
      if (contentHash(content) !== entry.hash) dirty.push(`  modified: ${entry.relPath}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') dirty.push(`   deleted: ${entry.relPath}`);
      else throw err;
    }
  }
  return dirty;
}

export async function pull(
  dir: string,
  server: string,
  token: string,
  opts: PullOptions = {}
): Promise<{ written: number; deleted: number }> {
  const limit = opts.limit ?? 200;
  const manifest = (await loadManifest(dir)) ?? emptyManifest(server);

  if (!opts.force) {
    const dirty = await findLocalChanges(dir, manifest);
    if (dirty.length > 0) {
      throw new Error(
        `local edits not yet pushed:\n${dirty.join('\n')}\n\nRun \`docdrop push\` first, or \`docdrop pull --force\` to discard them.`
      );
    }
  }

  const client = new DocDropClient(server, token);
  const hlc = makeHlc(manifest.hlc);
  let written = 0;
  let deleted = 0;
  let hasMore = true;

  while (hasMore) {
    const page = await client.pull(manifest.cursor, limit);
    for (const remote of page.changes) {
      hlc.observe(remote.updated_at);
      const entry = manifest.notes[remote.id];
      // server is authoritative on pull; skip anything not newer than what we already recorded
      if (entry && remote.updated_at <= entry.updated_at) continue;
      const result = await applyRemoteToDisk(dir, manifest, remote);
      if (result === 'written') written++;
      else if (result === 'deleted') deleted++;
    }
    manifest.cursor = page.cursor;
    manifest.hlc = hlc.value;
    manifest.server = server;
    await saveManifest(dir, manifest);
    hasMore = page.hasMore;
  }

  return { written, deleted };
}

export { MANIFEST_NAME };
