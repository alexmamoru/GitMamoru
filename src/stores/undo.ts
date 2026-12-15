/**
 * Undo / redo history per repository, for the session only (UNDO-4).
 * Each entry is a recorded step (HEAD and the branches before and after an
 * operation) or a barrier: an operation that cannot be undone, such as a push.
 */
import { create } from "zustand";

import type { UndoMode } from "../types/generated/UndoMode";
import type { FileContent } from "../types/generated/FileContent";
import type { UndoStep } from "../types/generated/UndoStep";

/** What an entry did, for the button's tooltip ("Undo commit abc1234"). */
export type UndoKind =
  | "commit"
  | "amend"
  | "checkout"
  | "branchCreate"
  | "branchDelete"
  | "branchRename"
  | "detach"
  | "merge"
  | "fastForward"
  | "rebase"
  | "interactiveRebase"
  | "cherryPick"
  | "revert"
  | "reset"
  | "reword"
  | "discard"
  | "push"
  | "pull";

export interface UndoEntry {
  kind: UndoKind;
  values: Record<string, string>;
  mode: UndoMode;
  /** Branches and HEAD before and after; `null` for a barrier or a discard. */
  step: UndoStep | null;
  /** Contents of discarded files before and after the discard. */
  files?: { before: FileContent[]; after: FileContent[] };
}

/** Whether the entry can be undone or redone (a barrier cannot). */
export function replayable(entry: UndoEntry | undefined): boolean {
  return Boolean(entry && (entry.step ?? entry.files));
}

export interface UndoHistory {
  past: UndoEntry[];
  future: UndoEntry[];
  /** An undo or redo is running. */
  busy: boolean;
}

/** Older entries are dropped; undoing that far back is rarely safe anyway. */
export const UNDO_LIMIT = 50;

export const EMPTY_HISTORY: UndoHistory = { past: [], future: [], busy: false };

interface UndoStore {
  histories: Record<string, UndoHistory | undefined>;
  /** A new operation: it becomes the one to undo, and redo is no longer possible. */
  record: (path: string, entry: UndoEntry) => void;
  /** Moves the last entry between the lists after a successful undo or redo. */
  moved: (path: string, direction: "undo" | "redo") => void;
  setBusy: (path: string, busy: boolean) => void;
  forget: (path: string) => void;
}

export const useUndo = create<UndoStore>((set) => {
  const change = (path: string, update: (h: UndoHistory) => UndoHistory) => {
    set((state) => ({
      histories: {
        ...state.histories,
        [path]: update(state.histories[path] ?? EMPTY_HISTORY),
      },
    }));
  };
  return {
    histories: {},
    record: (path, entry) => {
      change(path, (h) => ({
        ...h,
        past: [...h.past, entry].slice(-UNDO_LIMIT),
        future: [],
      }));
    },
    moved: (path, direction) => {
      change(path, (h) => {
        const from = direction === "undo" ? h.past : h.future;
        const entry = from.at(-1);
        if (!entry) return h;
        return direction === "undo"
          ? { ...h, past: h.past.slice(0, -1), future: [...h.future, entry] }
          : { ...h, past: [...h.past, entry], future: h.future.slice(0, -1) };
      });
    },
    setBusy: (path, busy) => {
      change(path, (h) => ({ ...h, busy }));
    },
    forget: (path) => {
      set((state) => ({
        histories: Object.fromEntries(
          Object.entries(state.histories).filter(([key]) => key !== path),
        ),
      }));
    },
  };
});
