import { create } from "zustand";

export type DialogId = "clone" | "init";

interface UiState {
  paletteOpen: boolean;
  dialog: DialogId | null;
  /** Incremented to move the focus to the graph search field. */
  searchFocus: number;
  /** Where user-supplied translation files are read from; known after start. */
  localesDirectory: string | null;
  /** Tab waiting for the user to confirm that it should close. */
  closingTab: string | null;
  setClosingTab: (tabId: string | null) => void;
  setPaletteOpen: (open: boolean) => void;
  focusSearch: () => void;
  openDialog: (dialog: DialogId | null) => void;
  setLocalesDirectory: (directory: string) => void;
}

/** Transient window-level UI state that is not persisted. */
export const useUi = create<UiState>((set) => ({
  paletteOpen: false,
  dialog: null,
  searchFocus: 0,
  localesDirectory: null,
  closingTab: null,
  setClosingTab: (closingTab) => {
    set({ closingTab });
  },
  setPaletteOpen: (paletteOpen) => {
    set({ paletteOpen });
  },
  focusSearch: () => {
    set((state) => ({ searchFocus: state.searchFocus + 1 }));
  },
  openDialog: (dialog) => {
    set({ dialog });
  },
  setLocalesDirectory: (localesDirectory) => {
    set({ localesDirectory });
  },
}));
