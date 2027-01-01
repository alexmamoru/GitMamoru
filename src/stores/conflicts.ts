import { create } from "zustand";

import { showCentre } from "./tabs";

interface ConflictStore {
  /** The conflicted file a tab shows in its centre, per repository. */
  files: Record<string, string | undefined>;
  open: (path: string, file: string) => void;
  /** Back to the graph. */
  close: (path: string) => void;
}

export const useConflicts = create<ConflictStore>((set) => ({
  files: {},
  open: (path, file) => {
    set((state) => ({ files: { ...state.files, [path]: file } }));
    showCentre(path, "conflict");
  },
  close: (path) => {
    set((state) => ({ files: { ...state.files, [path]: undefined } }));
    showCentre(path, "graph");
  },
}));
