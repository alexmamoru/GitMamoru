import { create } from "zustand";

export type DialogId = "clone" | "init";

interface UiState {
  paletteOpen: boolean;
  dialog: DialogId | null;
  /** Where user-supplied translation files are read from; known after start. */
  localesDirectory: string | null;
  setPaletteOpen: (open: boolean) => void;
  openDialog: (dialog: DialogId | null) => void;
  setLocalesDirectory: (directory: string) => void;
}

/** Transient window-level UI state that is not persisted. */
export const useUi = create<UiState>((set) => ({
  paletteOpen: false,
  dialog: null,
  localesDirectory: null,
  setPaletteOpen: (paletteOpen) => {
    set({ paletteOpen });
  },
  openDialog: (dialog) => {
    set({ dialog });
  },
  setLocalesDirectory: (localesDirectory) => {
    set({ localesDirectory });
  },
}));
