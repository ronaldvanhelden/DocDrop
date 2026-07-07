import type { SearchResult } from '@docdrop/shared';
import fuzzysort from 'fuzzysort';
import { listLiveNotes } from '../db/notesRepo';

/** Offline fallback: fuzzy title match first, then substring scan over content. */
export async function localSearch(query: string): Promise<SearchResult[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const notes = await listLiveNotes();

  const titleHits = fuzzysort.go(query, notes, { key: 'title', limit: 15 }).map((r) => r.obj);
  const seen = new Set(titleHits.map((n) => n.id));

  const contentHits = notes.filter((n) => !seen.has(n.id) && n.content.toLowerCase().includes(q)).slice(0, 15);

  return [...titleHits, ...contentHits].slice(0, 20).map((n) => {
    const idx = n.content.toLowerCase().indexOf(q);
    const snippet =
      idx === -1
        ? n.content.slice(0, 120)
        : `…${n.content.slice(Math.max(0, idx - 40), idx + q.length + 60)}…`;
    return { id: n.id, title: n.title, path: n.path, snippet: snippet.replace(/\n+/g, ' ') };
  });
}
