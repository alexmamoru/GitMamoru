/** The file history or blame a tab shows in its centre (HIST, BLAME). */
import { create } from "zustand";

import i18n from "../i18n";
import { useGraph } from "./graph";
import { notifyInfo } from "./notifications";
import { showCentre } from "./tabs";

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
    showCentre(path, "file");
  },
  close: (path) => {
    set((state) => ({ targets: { ...state.targets, [path]: undefined } }));
    showCentre(path, "graph");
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

/** Selects a commit in the graph and shows the graph (HIST-5, BLAME-2). */
export function showInGraph(path: string, oid: string) {
  useFileView.getState().close(path);
  void useGraph
    .getState()
    .revealCommit(path, oid)
    .then((found) => {
      if (!found) notifyInfo(i18n.t("fileView.notInGraph"));
    });
}
