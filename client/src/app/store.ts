import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type SyncStatus = 'offline' | 'idle' | 'syncing' | 'error' | 'unauthenticated';

interface UiState {
  activeNoteId: string | null;
  showSidebar: boolean;
  showEditor: boolean;
  showPreview: boolean;
  /** Mobile single-pane mode: which pane is visible. */
  mobilePane: 'edit' | 'preview';
  tagFilter: string | null;
  switcherOpen: boolean;
  searchOpen: boolean;
  tokensOpen: boolean;
  syncStatus: SyncStatus;
  syncMessage: string | null;
  setActiveNote: (id: string | null) => void;
  togglePane: (pane: 'sidebar' | 'editor' | 'preview') => void;
  setMobilePane: (p: 'edit' | 'preview') => void;
  setTagFilter: (tag: string | null) => void;
  setSwitcherOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setTokensOpen: (open: boolean) => void;
  setSyncStatus: (s: SyncStatus, message?: string | null) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      activeNoteId: null,
      showSidebar: true,
      showEditor: true,
      showPreview: true,
      mobilePane: 'edit',
      tagFilter: null,
      switcherOpen: false,
      searchOpen: false,
      tokensOpen: false,
      syncStatus: 'idle',
      syncMessage: null,
      setActiveNote: (id) => set({ activeNoteId: id }),
      togglePane: (pane) =>
        set((s) => {
          if (pane === 'sidebar') return { showSidebar: !s.showSidebar };
          if (pane === 'editor') {
            // never allow both panes off
            return { showEditor: !s.showEditor || !s.showPreview, showPreview: s.showPreview || s.showEditor };
          }
          return { showPreview: !s.showPreview || !s.showEditor, showEditor: s.showEditor || s.showPreview };
        }),
      setMobilePane: (p) => set({ mobilePane: p }),
      setTagFilter: (tag) => set({ tagFilter: tag }),
      setSwitcherOpen: (open) => set({ switcherOpen: open }),
      setSearchOpen: (open) => set({ searchOpen: open }),
      setTokensOpen: (open) => set({ tokensOpen: open }),
      setSyncStatus: (syncStatus, syncMessage = null) => set({ syncStatus, syncMessage }),
    }),
    {
      name: 'docdrop-ui',
      partialize: (s) => ({
        activeNoteId: s.activeNoteId,
        showSidebar: s.showSidebar,
        showEditor: s.showEditor,
        showPreview: s.showPreview,
      }),
    }
  )
);
