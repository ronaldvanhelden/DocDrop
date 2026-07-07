import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import fuzzysort from 'fuzzysort';
import { db } from '../db/db';
import { createNote } from '../db/notesRepo';
import { useUiStore } from '../app/store';

export function QuickSwitcher() {
  const { switcherOpen, setSwitcherOpen, setActiveNote } = useUiStore();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const notes = useLiveQuery(() => db.notes.filter((n) => n.deleted === 0).toArray(), []) ?? [];

  const results = useMemo(() => {
    if (!query) {
      return [...notes].sort((a, b) => b.updated_at - a.updated_at).slice(0, 12);
    }
    return fuzzysort
      .go(query, notes, { keys: ['title', 'path'], limit: 12 })
      .map((r) => r.obj);
  }, [query, notes]);

  useEffect(() => {
    if (switcherOpen) {
      setQuery('');
      setSelected(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [switcherOpen]);

  useEffect(() => setSelected(0), [query]);

  if (!switcherOpen) return null;

  const open = (id: string) => {
    setActiveNote(id);
    setSwitcherOpen(false);
  };

  const createAndOpen = async () => {
    if (!query.trim()) return;
    const note = await createNote({ title: query.trim() });
    open(note.id);
  };

  const onKeyDown = async (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setSwitcherOpen(false);
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      await createAndOpen();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results[selected]) open(results[selected].id);
      else await createAndOpen();
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setSwitcherOpen(false)}>
      <div className="modal switcher" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Jump to note… (Shift+Enter creates)"
        />
        <ul>
          {results.map((n, i) => (
            <li key={n.id} className={i === selected ? 'selected' : ''}>
              <button onClick={() => open(n.id)} onMouseEnter={() => setSelected(i)}>
                <span className="switcher-title">{n.title}</span>
                {n.path && <span className="switcher-path">{n.path}/</span>}
              </button>
            </li>
          ))}
          {results.length === 0 && (
            <li className="switcher-empty">
              No match — <kbd>Enter</kbd> creates “{query.trim() || '…'}”
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
