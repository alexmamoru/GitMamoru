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
  /** Profile to switch to once the user agrees to lose unsaved edits. */
  pendingProfile: number | null;
  setPendingProfile: (id: number | null) => void;
  /** Unfinished work a restart would end, while the user is asked about it. */
  restartReasons: string[] | null;
  setRestartReasons: (reasons: string[] | null) => void;
  /** The section of the settings that is shown. */
  settingsSection: string;
  setSettingsSection: (section: string) => void;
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
  pendingProfile: null,
  setPendingProfile: (pendingProfile) => {
    set({ pendingProfile });
  },
  restartReasons: null,
  setRestartReasons: (restartReasons) => {
    set({ restartReasons });
  },
  settingsSection: "appearance",
  setSettingsSection: (settingsSection) => {
    set({ settingsSection });
  },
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
