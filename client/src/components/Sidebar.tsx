import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { extractTags } from '@docdrop/shared';
import { db, type LocalNote } from '../db/db';
import { createNote, deleteNote, moveNote } from '../db/notesRepo';
import { useUiStore } from '../app/store';

interface TreeFolder {
  name: string;
  path: string;
  folders: TreeFolder[];
  notes: LocalNote[];
}

function buildTree(notes: LocalNote[]): TreeFolder {
  const root: TreeFolder = { name: '', path: '', folders: [], notes: [] };
  const folders = new Map<string, TreeFolder>([['', root]]);

  const getFolder = (path: string): TreeFolder => {
    const existing = folders.get(path);
    if (existing) return existing;
    const idx = path.lastIndexOf('/');
    const parent = getFolder(idx === -1 ? '' : path.slice(0, idx));
    const folder: TreeFolder = { name: path.slice(idx + 1), path, folders: [], notes: [] };
    parent.folders.push(folder);
    folders.set(path, folder);
    return folder;
  };

  for (const note of notes) getFolder(note.path).notes.push(note);
  const sortRec = (f: TreeFolder) => {
    f.folders.sort((a, b) => a.name.localeCompare(b.name));
    f.notes.sort((a, b) => a.title.localeCompare(b.title));
    f.folders.forEach(sortRec);
  };
  sortRec(root);
  return root;
}

function FolderView({ folder, depth }: { folder: TreeFolder; depth: number }) {
  const [collapsed, setCollapsed] = useState(false);
  const { activeNoteId, setActiveNote } = useUiStore();

  return (
    <div className="tree-folder">
      {folder.path !== '' && (
        <button
          className="tree-folder-label"
          style={{ paddingLeft: depth * 14 }}
          onClick={() => setCollapsed(!collapsed)}
        >
          <span className="tree-chevron">{collapsed ? '▸' : '▾'}</span> {folder.name}
        </button>
      )}
      {!collapsed && (
        <>
          {folder.folders.map((f) => (
            <FolderView key={f.path} folder={f} depth={depth + 1} />
          ))}
          {folder.notes.map((n) => (
            <div key={n.id} className={`tree-note ${n.id === activeNoteId ? 'active' : ''}`}>
              <button
                className="tree-note-title"
                style={{ paddingLeft: (folder.path === '' ? 0 : depth + 1) * 14 }}
                onClick={() => setActiveNote(n.id)}
              >
                {n.title}
                {n.dirty === 1 && <span className="dirty-dot" title="Not yet synced" />}
              </button>
              <span className="tree-note-actions">
                <button
                  title="Move note (edit folder path)"
                  onClick={async () => {
                    const path = prompt('Folder path (empty for root):', n.path);
                    if (path !== null) await moveNote(n.id, path);
                  }}
                >
                  ↦
                </button>
                <button
                  title="Delete note"
                  onClick={async () => {
                    if (confirm(`Delete "${n.title}"?`)) {
                      await deleteNote(n.id);
                      if (activeNoteId === n.id) setActiveNote(null);
                    }
                  }}
                >
                  ✕
                </button>
              </span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function Sidebar() {
  const { tagFilter, setTagFilter, setActiveNote, setSearchOpen, setTokensOpen } = useUiStore();
  const notes = useLiveQuery(() => db.notes.filter((n) => n.deleted === 0).toArray(), []) ?? [];

  const filtered = useMemo(
    () => (tagFilter ? notes.filter((n) => extractTags(n.content).includes(tagFilter)) : notes),
    [notes, tagFilter]
  );
  const tree = useMemo(() => buildTree(filtered), [filtered]);

  const newNote = async (path = '') => {
    const note = await createNote({ path });
    setActiveNote(note.id);
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title">DocDrop</span>
        <span className="sidebar-actions">
          <button title="Search (Ctrl+Shift+F)" onClick={() => setSearchOpen(true)}>
            🔍
          </button>
          <button title="Access tokens (CLI sync)" onClick={() => setTokensOpen(true)}>
            🔑
          </button>
          <button title="New note" onClick={() => newNote()}>
            ＋
          </button>
        </span>
      </div>
      {tagFilter && (
        <div className="tag-filter-banner">
          Filtering: <strong>#{tagFilter}</strong>
          <button onClick={() => setTagFilter(null)}>clear</button>
        </div>
      )}
      <div className="sidebar-tree">
        {filtered.length === 0 ? (
          <div className="sidebar-empty">
            {tagFilter ? 'No notes with this tag.' : 'No notes yet — create one!'}
          </div>
        ) : (
          <FolderView folder={tree} depth={0} />
        )}
      </div>
      <div className="sidebar-footer">
        <SyncBadge />
      </div>
    </aside>
  );
}

function SyncBadge() {
  const { syncStatus, syncMessage } = useUiStore();
  const labels: Record<string, string> = {
    offline: '⚡ offline — edits saved locally',
    idle: '✓ synced',
    syncing: '↻ syncing…',
    error: '⚠ sync error',
    unauthenticated: '⚠ sign in to sync',
  };
  return (
    <span className={`sync-badge sync-${syncStatus}`} title={syncMessage ?? undefined}>
      {labels[syncStatus]}
    </span>
  );
}
