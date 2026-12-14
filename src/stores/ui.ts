import { create } from "zustand";

interface UiState {
  paletteOpen: boolean;
  /** Where user-supplied translation files are read from; known after start. */
  localesDirectory: string | null;
  setPaletteOpen: (open: boolean) => void;
  setLocalesDirectory: (directory: string) => void;
}

/** Transient window-level UI state that is not persisted. */
export const useUi = create<UiState>((set) => ({
  paletteOpen: false,
  localesDirectory: null,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setLocalesDirectory: (localesDirectory) => set({ localesDirectory }),
}));
