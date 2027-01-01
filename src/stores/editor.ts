/** The working tree file a tab edits in its centre (EDIT-1..3). */
import { create } from "zustand";

import { showCentre } from "./tabs";

interface EditorStore {
  files: Record<string, string | undefined>;
  /** Unsaved changes, per repository: closing asks first. */
  dirty: Record<string, boolean | undefined>;
  open: (path: string, file: string) => void;
  close: (path: string) => void;
  setDirty: (path: string, dirty: boolean) => void;
}

export const useEditor = create<EditorStore>((set) => ({
  files: {},
  dirty: {},
  open: (path, file) => {
    set((state) => ({
      files: { ...state.files, [path]: file },
      dirty: { ...state.dirty, [path]: false },
    }));
    showCentre(path, "editor");
  },
  close: (path) => {
    set((state) => ({
      files: { ...state.files, [path]: undefined },
      dirty: { ...state.dirty, [path]: false },
    }));
    showCentre(path, "graph");
  },
  setDirty: (path, dirty) => {
    set((state) => ({ dirty: { ...state.dirty, [path]: dirty } }));
  },
}));
