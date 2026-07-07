import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { updateContent, renameNote } from '../db/notesRepo';
import { Editor } from '../editor/Editor';
import { Preview } from '../preview/Preview';
import { useUiStore } from '../app/store';

/**
 * Split view for one note. The editor is uncontrolled; content flows one-way
 * editor → (150 ms debounce) preview and editor → (500 ms debounce) Dexie.
 */
export function NoteView({ noteId }: { noteId: string }) {
  const note = useLiveQuery(() => db.notes.get(noteId), [noteId]);
  const { showEditor, showPreview, mobilePane, setMobilePane } = useUiStore();

  if (note === undefined) return null; // loading
  if (!note || note.deleted) return <EmptyState message="This note was deleted." />;

  // key by the *loaded* note's id: useLiveQuery briefly yields the previous
  // note while requerying, and the uncontrolled editor/title must only mount
  // once the right data is actually here
  return <LoadedNote key={note.id} noteId={note.id} initialContent={note.content} storedContent={note.content} dirty={note.dirty} title={note.title} path={note.path} showEditor={showEditor} showPreview={showPreview} mobilePane={mobilePane} setMobilePane={setMobilePane} />;
}

function LoadedNote({
  noteId,
  initialContent,
  storedContent,
  dirty,
  title,
  path,
  showEditor,
  showPreview,
  mobilePane,
  setMobilePane,
}: {
  noteId: string;
  initialContent: string;
  storedContent: string;
  dirty: 0 | 1;
  title: string;
  path: string;
  showEditor: boolean;
  showPreview: boolean;
  mobilePane: 'edit' | 'preview';
  setMobilePane: (p: 'edit' | 'preview') => void;
}) {
  const [previewContent, setPreviewContent] = useState(initialContent);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const previewTimer = useRef<ReturnType<typeof setTimeout>>();
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  const latestDoc = useRef(initialContent);

  // Sync replaced this note while we had no pending edits (LWW loss or a
  // remote update): reload the editor so the screen matches the store.
  useEffect(() => {
    if (dirty === 0 && storedContent !== latestDoc.current) {
      latestDoc.current = storedContent;
      clearTimeout(previewTimer.current);
      clearTimeout(saveTimer.current);
      saveTimer.current = undefined;
      setPreviewContent(storedContent);
      setEditorEpoch((e) => e + 1);
    }
  }, [storedContent, dirty]);

  const onChange = useCallback(
    (doc: string) => {
      latestDoc.current = doc;
      clearTimeout(previewTimer.current);
      previewTimer.current = setTimeout(() => setPreviewContent(doc), 150);
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => void updateContent(noteId, doc), 500);
    },
    [noteId]
  );

  // flush pending save on unmount / note switch so edits are never lost
  useEffect(() => {
    return () => {
      clearTimeout(previewTimer.current);
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        void db.notes.get(noteId).then((n) => {
          if (n && n.content !== latestDoc.current) void updateContent(noteId, latestDoc.current);
        });
      }
    };
  }, [noteId]);

  const onRename = (newTitle: string) => {
    const clean = newTitle.trim();
    if (clean && clean !== title) void renameNote(noteId, clean);
  };

  return (
    <div className="note-view">
      <div className="note-header">
        <input
          key={title}
          className="note-title-input"
          defaultValue={title}
          onBlur={(e) => onRename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        {path && <span className="note-path">{path}/</span>}
        <div className="mobile-pane-toggle">
          <button className={mobilePane === 'edit' ? 'active' : ''} onClick={() => setMobilePane('edit')}>
            Edit
          </button>
          <button className={mobilePane === 'preview' ? 'active' : ''} onClick={() => setMobilePane('preview')}>
            Preview
          </button>
        </div>
      </div>
      <div className={`note-panes mobile-${mobilePane}`}>
        {showEditor && (
          <div className="pane pane-editor">
            <Editor key={editorEpoch} initialDoc={editorEpoch === 0 ? initialContent : latestDoc.current} onChange={onChange} />
          </div>
        )}
        {showPreview && (
          <div className="pane pane-preview">
            <Preview content={previewContent} notePath={path} />
          </div>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <div className="empty-state">{message}</div>;
}
