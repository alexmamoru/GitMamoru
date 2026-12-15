/** The comparison a tab shows in its centre (CMP-1..5, BR-5). */
import { create } from "zustand";

import { useTabs } from "./tabs";

export interface CompareTarget {
  /** Full ref name or commit id. */
  base: string;
  baseLabel: string;
  /** `null` compares with the working tree. */
  target: string | null;
  targetLabel: string;
}

interface CompareStore {
  targets: Record<string, CompareTarget | undefined>;
  open: (path: string, target: CompareTarget) => void;
  close: (path: string) => void;
}

export const useCompare = create<CompareStore>((set) => ({
  targets: {},
  open: (path, target) => {
    set((state) => ({ targets: { ...state.targets, [path]: target } }));
    const tab = useTabs.getState().tabs.find((t) => t.path === path);
    if (tab) useTabs.getState().setCentre(tab.id, "compare");
  },
  close: (path) => {
    set((state) => ({ targets: { ...state.targets, [path]: undefined } }));
    const tab = useTabs.getState().tabs.find((t) => t.path === path);
    if (tab) useTabs.getState().setCentre(tab.id, "graph");
  },
}));

/** Compares `base` with the checked-out branch (or HEAD). */
export function compareWithHead(
  path: string,
  base: string,
  baseLabel: string,
  head: { name: string | null },
) {
  useCompare.getState().open(path, {
    base,
    baseLabel,
    target: head.name ? `refs/heads/${head.name}` : "HEAD",
    targetLabel: head.name ?? "HEAD",
  });
}
