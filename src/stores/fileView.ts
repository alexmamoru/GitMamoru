/** The file history or blame a tab shows in its centre (HIST, BLAME). */
import { create } from "zustand";

import { useTabs } from "./tabs";

export type FileViewMode = "history" | "blame";

export interface FileViewTarget {
  file: string;
  mode: FileViewMode;
  /** Blame at this commit; `null` for the working tree file. */
  rev: string | null;
  /** The commit to select in the history. */
  focus: string | null;
}

interface FileViewStore {
  targets: Record<string, FileViewTarget | undefined>;
  open: (path: string, target: FileViewTarget) => void;
  close: (path: string) => void;
}

export const useFileView = create<FileViewStore>((set) => ({
  targets: {},
  open: (path, target) => {
    set((state) => ({ targets: { ...state.targets, [path]: target } }));
    const tab = useTabs.getState().tabs.find((t) => t.path === path);
    if (tab) useTabs.getState().setCentre(tab.id, "file");
  },
  close: (path) => {
    set((state) => ({ targets: { ...state.targets, [path]: undefined } }));
    const tab = useTabs.getState().tabs.find((t) => t.path === path);
    if (tab) useTabs.getState().setCentre(tab.id, "graph");
  },
}));

/** Opens the history or blame of `file`. */
export function openFileView(
  path: string,
  file: string,
  mode: FileViewMode,
  rev: string | null = null,
  focus: string | null = null,
) {
  useFileView.getState().open(path, { file, mode, rev, focus });
}
