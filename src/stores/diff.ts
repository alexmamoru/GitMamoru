import { create } from "zustand";

import type { DiffSource } from "../types/generated/DiffSource";
import type { StatusEntry } from "../types/generated/StatusEntry";
import { useTabs } from "./tabs";

/** The file whose diff a tab shows in its centre. */
export interface DiffTarget {
  file: string;
  source: DiffSource;
  /** Files of the same list, for previous / next file. */
  siblings: string[];
  /**
   * The merged commits, when the newer version is a merge result that is a
   * tree without a commit: its lines come from these.
   */
  mergeParents?: string[];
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

/** The entry's former name, when it was moved or renamed on that side. */
export function movedFrom(
  entry: StatusEntry,
  side: "unstaged" | "staged",
): string | null {
  const change = side === "staged" ? entry.index : entry.worktree;
  return change === "renamed" ? entry.origPath : null;
}

/**
 * The paths Git needs for an action on `entries` of one side: a moved file
 * has two, and acting on the new one alone would leave half of the move.
 */
export function pathsFor(
  entries: readonly StatusEntry[],
  side: "unstaged" | "staged",
): string[] {
  return entries.flatMap((entry) => {
    const old = movedFrom(entry, side);
    return old === null ? [entry.path] : [entry.path, old];
  });
}

/**
 * Whether `file` no longer has changes on that side: nothing left to stage
 * for an unstaged diff, nothing staged for a staged one.
 */
export function diffGone(
  entries: readonly StatusEntry[],
  file: string,
  side: "unstaged" | "staged",
): boolean {
  const entry = entries.find((e) => e.path === file);
  if (!entry) return true;
  if (entry.conflict !== null) return false;
  return side === "unstaged"
    ? entry.worktree === null && !entry.untracked
    : entry.index === null;
}
