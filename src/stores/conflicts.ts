import { create } from "zustand";

import { useTabs } from "./tabs";

interface ConflictStore {
  /** The conflicted file a tab shows in its centre, per repository. */
  files: Record<string, string | undefined>;
  open: (path: string, file: string) => void;
  /** Back to the graph. */
  close: (path: string) => void;
}

function setCentre(path: string, centre: "conflict" | "graph") {
  const tab = useTabs.getState().tabs.find((t) => t.path === path);
  if (tab) useTabs.getState().setCentre(tab.id, centre);
}

export const useConflicts = create<ConflictStore>((set) => ({
  files: {},
  open: (path, file) => {
    set((state) => ({ files: { ...state.files, [path]: file } }));
    setCentre(path, "conflict");
  },
  close: (path) => {
    set((state) => ({ files: { ...state.files, [path]: undefined } }));
    setCentre(path, "graph");
  },
}));
