import { randomUUID } from 'node:crypto';
import type { PushChange } from '@docdrop/shared';
import type { Manifest } from './manifest.js';
import type { DiskFile } from './files.js';

export type ChangeKind = 'new' | 'edit' | 'move' | 'delete';

export interface PlannedChange {
  kind: ChangeKind;
  change: PushChange;
  /** Target on-disk location, or null for a delete. */
  relPath: string | null;
  /** Content hash to record in the manifest once the change is accepted ('' for delete). */
  hash: string;
}

interface DiffDeps {
  nextTs: () => number;
  newId?: () => string;
}

/**
 * Compare the on-disk markdown files against the manifest and classify every
 * change to push. Pure and deterministic given `nextTs`/`newId` — the unit test
 * seat. Classification:
 *  - edit   : a tracked file at the same relPath whose content hash changed
 *  - move   : a tracked file that vanished, re-found elsewhere with identical content
 *  - new    : an untracked file with no matching tracked note
 *  - delete : a tracked note whose file is gone and content matched nothing
 * Unchanged files produce no change.
 */
export function buildChangeSet(manifest: Manifest, disk: DiskFile[], deps: DiffDeps): PlannedChange[] {
  const newId = deps.newId ?? randomUUID;
  const planned: PlannedChange[] = [];

  const liveEntries = Object.values(manifest.notes).filter((e) => e.deleted === 0);
  const entryByRel = new Map(liveEntries.map((e) => [e.relPath, e]));
  const diskByRel = new Map(disk.map((f) => [f.relPath, f]));

  const untracked: DiskFile[] = [];
  const consumed = new Set<string>(); // entry ids handled

  // Pass 1: files sitting where a note was last synced → edit or unchanged.
  for (const file of disk) {
    const entry = entryByRel.get(file.relPath);
    if (!entry) {
      untracked.push(file);
      continue;
    }
    consumed.add(entry.id);
    if (entry.hash === file.hash) continue; // unchanged
    planned.push({
      kind: 'edit',
      // folder/filename unchanged (same relPath) → keep the note's true server path/title
      change: {
        id: entry.id,
        path: entry.path,
        title: entry.title,
        content: file.content,
        updated_at: deps.nextTs(),
        deleted: 0,
        rev: entry.rev + 1,
      },
      relPath: file.relPath,
      hash: file.hash,
    });
  }

  // Missing = tracked notes whose file is no longer where we left it.
  const missing = liveEntries.filter((e) => !consumed.has(e.id) && !diskByRel.has(e.relPath));

  // Pass 2: pair an untracked file with a missing note of identical content → move/rename.
  const missingByHash = new Map<string, typeof missing>();
  for (const e of missing) {
    const list = missingByHash.get(e.hash) ?? [];
    list.push(e);
    missingByHash.set(e.hash, list);
  }
  const moved = new Set<string>();
  for (const file of untracked) {
    const candidates = missingByHash.get(file.hash);
    const entry = candidates?.find((e) => !moved.has(e.id));
    if (entry) {
      moved.add(entry.id);
      planned.push({
        kind: 'move',
        // file relocated → derive path/title from its new on-disk location
        change: {
          id: entry.id,
          path: file.path,
          title: file.title,
          content: file.content,
          updated_at: deps.nextTs(),
          deleted: 0,
          rev: entry.rev + 1,
        },
        relPath: file.relPath,
        hash: file.hash,
      });
    } else {
      planned.push({
        kind: 'new',
        change: {
          id: newId(),
          path: file.path,
          title: file.title,
          content: file.content,
          updated_at: deps.nextTs(),
          deleted: 0,
          rev: 1,
        },
        relPath: file.relPath,
        hash: file.hash,
      });
    }
  }

  // Pass 3: unmatched missing notes → tombstones.
  for (const entry of missing) {
    if (moved.has(entry.id)) continue;
    planned.push({
      kind: 'delete',
      change: {
        id: entry.id,
        path: entry.path,
        title: entry.title,
        content: '',
        updated_at: deps.nextTs(),
        deleted: 1,
        rev: entry.rev + 1,
      },
      relPath: null,
      hash: '',
    });
  }

  return planned;
}
