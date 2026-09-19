import type { Note } from '@docdrop/shared';
import { contentHash, type Manifest } from './manifest.js';
import { deriveRelPath, removeNoteFile, writeNoteFile } from './files.js';

/** The subset of a note needed to materialize it on disk. */
export type NoteLike = Pick<Note, 'id' | 'path' | 'title' | 'content' | 'updated_at' | 'deleted' | 'rev'>;

/**
 * Write (or delete) a note's file on disk and update its manifest entry to match.
 * Used by pull and by push's stale-conflict adoption. Handles rename/move (old file
 * removed) and unique-filename collisions against other live notes.
 */
export async function applyRemoteToDisk(
  dir: string,
  manifest: Manifest,
  note: NoteLike
): Promise<'written' | 'deleted' | 'noop'> {
  const prev = manifest.notes[note.id];

  if (note.deleted) {
    const removed = prev && prev.deleted === 0;
    if (removed) await removeNoteFile(dir, prev.relPath);
    manifest.notes[note.id] = {
      id: note.id,
      path: note.path,
      title: note.title,
      relPath: prev?.relPath ?? '',
      updated_at: note.updated_at,
      rev: note.rev,
      deleted: 1,
      hash: '',
    };
    return removed ? 'deleted' : 'noop';
  }

  const taken = new Set(
    Object.values(manifest.notes)
      .filter((e) => e.deleted === 0 && e.id !== note.id)
      .map((e) => e.relPath)
  );
  const relPath = deriveRelPath(note.path, note.title, note.id, taken);
  if (prev && prev.deleted === 0 && prev.relPath !== relPath) await removeNoteFile(dir, prev.relPath);
  await writeNoteFile(dir, relPath, note.content);
  manifest.notes[note.id] = {
    id: note.id,
    path: note.path,
    title: note.title,
    relPath,
    updated_at: note.updated_at,
    rev: note.rev,
    deleted: 0,
    hash: contentHash(note.content),
  };
  return 'written';
}
