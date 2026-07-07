import { memo, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { useLiveQuery } from 'dexie-react-hooks';
import { normalizeTitle } from '@docdrop/shared';
import { remarkWikilink } from './remarkWikilink';
import { db } from '../db/db';
import { useUiStore } from '../app/store';
import { createNote } from '../db/notesRepo';

const schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'wiki-link', 'doc-tag'],
  attributes: {
    ...defaultSchema.attributes,
    'wiki-link': ['target', 'alias'],
    'doc-tag': ['tag'],
  },
};

/** title (normalized) → { id, updated_at }; newest note wins duplicate titles. */
function useTitleMap(): Map<string, string> {
  const map = useLiveQuery(async () => {
    const notes = await db.notes.filter((n) => n.deleted === 0).toArray();
    const byTitle = new Map<string, { id: string; updated_at: number }>();
    for (const n of notes) {
      const key = normalizeTitle(n.title);
      const existing = byTitle.get(key);
      if (!existing || n.updated_at > existing.updated_at) {
        byTitle.set(key, { id: n.id, updated_at: n.updated_at });
      }
    }
    return new Map([...byTitle].map(([k, v]) => [k, v.id]));
  }, []);
  return map ?? new Map();
}

function WikiLink({ target, alias, currentPath }: { target: string; alias: string; currentPath: string }) {
  const titleMap = useTitleMap();
  const setActiveNote = useUiStore((s) => s.setActiveNote);
  const resolvedId = titleMap.get(normalizeTitle(target));

  const onClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (resolvedId) {
      setActiveNote(resolvedId);
    } else {
      const note = await createNote({ title: target, path: currentPath });
      setActiveNote(note.id);
    }
  };

  return (
    <a
      href="#"
      className={resolvedId ? 'wikilink' : 'wikilink wikilink-dangling'}
      title={resolvedId ? target : `Create "${target}"`}
      onClick={onClick}
    >
      {alias}
    </a>
  );
}

function TagChip({ tag }: { tag: string }) {
  const setTagFilter = useUiStore((s) => s.setTagFilter);
  return (
    <button className="tag-chip" onClick={() => setTagFilter(tag)}>
      #{tag}
    </button>
  );
}

interface PreviewProps {
  content: string;
  /** Folder of the note being previewed — new notes from dangling links land here. */
  notePath: string;
}

export const Preview = memo(function Preview({ content, notePath }: PreviewProps) {
  const components = useMemo(
    () =>
      ({
        'wiki-link': (props: { target?: string; alias?: string }) => (
          <WikiLink target={props.target ?? ''} alias={props.alias ?? props.target ?? ''} currentPath={notePath} />
        ),
        'doc-tag': (props: { tag?: string }) => <TagChip tag={props.tag ?? ''} />,
      }) as Components,
    [notePath]
  );

  return (
    <div className="preview-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkWikilink]}
        rehypePlugins={[[rehypeSanitize, schema]]}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
