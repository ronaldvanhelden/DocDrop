import { useEffect, useRef, useState } from 'react';
import type { SearchResult } from '@docdrop/shared';
import { useUiStore } from '../app/store';
import { getAuthHeaders } from '../auth/msal';
import { localSearch } from '../search/localSearch';

export function SearchPanel() {
  const { searchOpen, setSearchOpen, setActiveNote } = useUiStore();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [mode, setMode] = useState<'server' | 'local'>('server');
  const inputRef = useRef<HTMLInputElement>(null);
  const debounce = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (searchOpen) {
      setQuery('');
      setResults([]);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [searchOpen]);

  useEffect(() => {
    clearTimeout(debounce.current);
    if (!query.trim()) {
      setResults([]);
      return;
    }
    debounce.current = setTimeout(() => void runSearch(query), 200);
    return () => clearTimeout(debounce.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const runSearch = async (q: string) => {
    if (navigator.onLine) {
      try {
        const headers = await getAuthHeaders();
        if (headers) {
          const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { headers });
          if (res.ok) {
            setResults((await res.json()) as SearchResult[]);
            setMode('server');
            return;
          }
        }
      } catch {
        // fall through to local
      }
    }
    setResults(await localSearch(q));
    setMode('local');
  };

  if (!searchOpen) return null;

  return (
    <div className="modal-backdrop" onClick={() => setSearchOpen(false)}>
      <div className="modal search-panel" onClick={(e) => e.stopPropagation()}>
        <div className="search-input-row">
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setSearchOpen(false)}
            placeholder="Search all notes…"
          />
          <span className={`search-mode-badge mode-${mode}`}>
            {mode === 'server' ? 'full-text' : 'offline'}
          </span>
        </div>
        <ul>
          {results.map((r) => (
            <li key={r.id}>
              <button
                onClick={() => {
                  setActiveNote(r.id);
                  setSearchOpen(false);
                }}
              >
                <span className="switcher-title">{r.title}</span>
                {r.path && <span className="switcher-path">{r.path}/</span>}
                <span className="search-snippet" dangerouslySetInnerHTML={{ __html: sanitizeSnippet(r.snippet) }} />
              </button>
            </li>
          ))}
          {query.trim() && results.length === 0 && <li className="switcher-empty">No results.</li>}
        </ul>
      </div>
    </div>
  );
}

/** Server snippets contain only <b> markers; strip everything else. */
function sanitizeSnippet(snippet: string): string {
  return snippet
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/&lt;(\/?)b&gt;/g, '<$1b>');
}
