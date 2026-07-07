import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import fuzzysort from 'fuzzysort';
import { listLiveNotes } from '../db/notesRepo';

/**
 * Completes `[[partial` with existing note titles. Async source: reads titles
 * from Dexie on demand (the note set is small enough that this stays instant).
 */
export async function wikilinkCompletionSource(context: CompletionContext): Promise<CompletionResult | null> {
  const trigger = context.matchBefore(/\[\[([^\][\n]*)$/);
  if (!trigger) return null;

  const query = trigger.text.slice(2);
  const notes = await listLiveNotes();
  const titles = [...new Set(notes.map((n) => n.title))];

  const options = (
    query
      ? fuzzysort.go(query, titles, { limit: 20 }).map((r) => r.target)
      : titles.slice(0, 20)
  ).map((title) => ({
    label: title,
    apply: `${title}]]`,
    type: 'text' as const,
  }));

  return {
    from: trigger.from + 2,
    options,
    filter: false,
  };
}
