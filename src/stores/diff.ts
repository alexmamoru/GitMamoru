import { create } from "zustand";

import type { DiffSource } from "../types/generated/DiffSource";
import { useTabs } from "./tabs";

/** The file whose diff a tab shows in its centre. */
export interface DiffTarget {
  file: string;
  source: DiffSource;
  /** Files of the same list, for previous / next file. */
  siblings: string[];
}

interface DiffStore {
  targets: Record<string, DiffTarget | undefined>;
  open: (path: string, target: DiffTarget) => void;
  /** Back to the graph. */
  close: (path: string) => void;
}

export const useDiff = create<DiffStore>((set) => ({
  targets: {},
  open: (path, target) => {
    set((state) => ({ targets: { ...state.targets, [path]: target } }));
    const tab = useTabs.getState().tabs.find((t) => t.path === path);
    if (tab) useTabs.getState().setCentre(tab.id, "diff");
  },
  close: (path) => {
    set((state) => ({ targets: { ...state.targets, [path]: undefined } }));
    const tab = useTabs.getState().tabs.find((t) => t.path === path);
    if (tab) useTabs.getState().setCentre(tab.id, "graph");
  },
}));

export function sameSource(a: DiffSource, b: DiffSource): boolean {
  if (a.kind === "commit" && b.kind === "commit") return a.oid === b.oid;
  if (a.kind === "versions" && b.kind === "versions")
    return a.from === b.from && a.to === b.to && a.fromPath === b.fromPath;
  return a.kind === b.kind;
}
