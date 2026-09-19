import { useEffect } from 'react';
import { useUiStore } from './store';
import { Sidebar } from '../components/Sidebar';
import { QuickSwitcher } from '../components/QuickSwitcher';
import { SearchPanel } from '../components/SearchPanel';
import { TokensPanel } from '../components/TokensPanel';
import { NoteView, EmptyState } from './NoteView';
import { UpdateToast } from '../components/UpdateToast';
import { SyncToasts } from '../components/SyncToasts';
import { initHlc } from '../sync/hlc';
import { startSyncEngine } from '../sync/syncEngine';
import { initAuth } from '../auth/msal';

export function App() {
  const { activeNoteId, showSidebar, togglePane, setSwitcherOpen, setSearchOpen } = useUiStore();

  useEffect(() => {
    let stop: (() => void) | undefined;
    void (async () => {
      await initHlc();
      await initAuth();
      stop = startSyncEngine();
    })();
    return () => stop?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && (e.key === 'p' || e.key === 'k')) {
        e.preventDefault();
        setSwitcherOpen(true);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        togglePane('preview');
      } else if (mod && e.key === 'b') {
        e.preventDefault();
        togglePane('sidebar');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePane, setSwitcherOpen, setSearchOpen]);

  return (
    <div className={`app-layout ${showSidebar ? '' : 'sidebar-hidden'}`}>
      {showSidebar && <Sidebar />}
      <main className="main-area">
        {activeNoteId ? (
          <NoteView noteId={activeNoteId} />
        ) : (
          <EmptyState message="Select a note, or press Ctrl+P to jump / create." />
        )}
      </main>
      <QuickSwitcher />
      <SearchPanel />
      <TokensPanel />
      <UpdateToast />
      <SyncToasts />
    </div>
  );
}
