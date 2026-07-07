import { DocDropClient } from './api.js';
import { buildChangeSet, type PlannedChange } from './diff.js';
import { applyRemoteToDisk } from './disk.js';
import { walkMarkdown } from './files.js';
import { makeHlc } from './hlc.js';
import { loadManifest, MANIFEST_NAME, saveManifest } from './manifest.js';

const MAX_CONTENT = 1_000_000; // server rejects a note over 1 MB
const MAX_BATCH_ITEMS = 500; // server push cap
const MAX_BATCH_BYTES = 9_000_000; // stay under the 10 MB body limit

export interface PushOptions {
  dryRun?: boolean;
}

/** Split planned changes into batches within the server's item and byte caps. */
function batch(planned: PlannedChange[]): PlannedChange[][] {
  const batches: PlannedChange[][] = [];
  let cur: PlannedChange[] = [];
  let bytes = 0;
  for (const p of planned) {
    const size = JSON.stringify(p.change).length;
    if (cur.length > 0 && (cur.length >= MAX_BATCH_ITEMS || bytes + size > MAX_BATCH_BYTES)) {
      batches.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(p);
    bytes += size;
  }
  if (cur.length > 0) batches.push(cur);
  return batches;
}

export async function push(
  dir: string,
  server: string,
  token: string,
  opts: PushOptions = {}
): Promise<{ applied: number; stale: number; skipped: number; planned: number }> {
  const manifest = await loadManifest(dir);
  if (!manifest) {
    throw new Error(`no ${MANIFEST_NAME} in ${dir} — run \`docdrop pull ${dir}\` first to initialize sync.`);
  }

  const disk = await walkMarkdown(dir);
  const hlc = makeHlc(manifest.hlc);
  let planned = buildChangeSet(manifest, disk, { nextTs: () => hlc.now() });

  const oversized = planned.filter((p) => p.change.content.length > MAX_CONTENT);
  for (const p of oversized) {
    console.warn(`skipping ${p.relPath}: ${p.change.content.length} bytes exceeds the 1 MB limit`);
  }
  planned = planned.filter((p) => p.change.content.length <= MAX_CONTENT);

  if (planned.length === 0) {
    console.log('nothing to push — disk is in sync.');
    return { applied: 0, stale: 0, skipped: oversized.length, planned: 0 };
  }

  if (opts.dryRun) {
    for (const p of planned) {
      console.log(`  ${p.kind.padEnd(6)} ${p.relPath ?? manifest.notes[p.change.id]?.relPath ?? p.change.title}`);
    }
    console.log(`\n${planned.length} change(s) would be pushed (dry run).`);
    return { applied: 0, stale: 0, skipped: oversized.length, planned: planned.length };
  }

  const client = new DocDropClient(server, token);
  const byId = new Map(planned.map((p) => [p.change.id, p]));
  let applied = 0;
  let stale = 0;

  for (const b of batch(planned)) {
    const { results } = await client.push(b.map((p) => p.change));
    for (const r of results) {
      const p = byId.get(r.id);
      if (!p) continue;
      if (r.status === 'applied') {
        applied++;
        if (p.kind === 'delete') {
          const prev = manifest.notes[p.change.id];
          manifest.notes[p.change.id] = {
            id: p.change.id,
            path: p.change.path,
            title: p.change.title,
            relPath: prev?.relPath ?? '',
            updated_at: r.updated_at,
            rev: p.change.rev,
            deleted: 1,
            hash: '',
          };
        } else {
          const prev = manifest.notes[p.change.id];
          // a move replaced the file's location on disk; drop the stale old entry mapping
          if (prev && prev.deleted === 0 && prev.relPath !== p.relPath) delete manifest.notes[p.change.id];
          manifest.notes[p.change.id] = {
            id: p.change.id,
            path: p.change.path,
            title: p.change.title,
            relPath: p.relPath!,
            updated_at: r.updated_at,
            rev: p.change.rev,
            deleted: 0,
            hash: p.hash,
          };
        }
      } else {
        // lost last-write-wins — adopt the server's winning copy onto disk
        stale++;
        hlc.observe(r.current.updated_at);
        await applyRemoteToDisk(dir, manifest, r.current);
        console.warn(
          `"${r.current.title || p.change.title}" changed on the server — your local edit was superseded.`
        );
      }
    }
    manifest.hlc = hlc.value;
    manifest.server = server;
    await saveManifest(dir, manifest);
  }

  return { applied, stale, skipped: oversized.length, planned: planned.length };
}
