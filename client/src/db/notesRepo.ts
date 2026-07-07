import type { Note } from '@docdrop/shared';
import { db, type LocalNote } from './db';
import { hlcNow } from '../sync/hlc';

function stamp(patch: Partial<Note>): Partial<LocalNote> {
  return { ...patch, updated_at: hlcNow(), dirty: 1 };
}

export async function createNote(opts: { title?: string; path?: string; content?: string } = {}): Promise<LocalNote> {
  const note: LocalNote = {
    id: crypto.randomUUID(),
    path: opts.path ?? '',
    title: opts.title ?? 'Untitled',
    content: opts.content ?? '',
    updated_at: hlcNow(),
    updated_by: '',
    deleted: 0,
    rev: 1,
    dirty: 1,
  };
  await db.notes.add(note);
  return note;
}

export async function updateContent(id: string, content: string): Promise<void> {
  await db.notes.update(id, { ...stamp({ content }), rev: await bumpRev(id) });
}

export async function renameNote(id: string, title: string): Promise<void> {
  await db.notes.update(id, { ...stamp({ title }), rev: await bumpRev(id) });
}

export async function moveNote(id: string, path: string): Promise<void> {
  const clean = path.replace(/^\/+|\/+$/g, '');
  await db.notes.update(id, { ...stamp({ path: clean }), rev: await bumpRev(id) });
}

/** Tombstone the note (content cleared to keep rows small); it still syncs. */
export async function deleteNote(id: string): Promise<void> {
  await db.notes.update(id, { ...stamp({ content: '', deleted: 1 }), rev: await bumpRev(id) });
}

async function bumpRev(id: string): Promise<number> {
  const note = await db.notes.get(id);
  return (note?.rev ?? 0) + 1;
}

export async function listLiveNotes(): Promise<LocalNote[]> {
  return db.notes.filter((n) => n.deleted === 0).toArray();
}
