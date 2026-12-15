/**
 * The question asked before a cherry-pick, as in the reference: commit the
 * picked changes at once, or leave them in the working tree, unstaged.
 */
import { create } from "zustand";

interface Pending {
  /** Commits picked, for the question. */
  count: number;
  run: (commit: boolean) => void;
}

interface CherryPickPrompt {
  pending: Record<string, Pending | undefined>;
  ask: (path: string, count: number, run: (commit: boolean) => void) => void;
  answer: (path: string, commit: boolean | null) => void;
}

export const useCherryPickPrompt = create<CherryPickPrompt>((set, get) => ({
  pending: {},
  ask: (path, count, run) => {
    set((state) => ({ pending: { ...state.pending, [path]: { count, run } } }));
  },
  /** `null` cancels. */
  answer: (path, commit) => {
    const pending = get().pending[path];
    set((state) => ({ pending: { ...state.pending, [path]: undefined } }));
    if (pending && commit !== null) pending.run(commit);
  },
}));
