import { create } from "zustand";

/** An unfinished commit message; kept per repository so switching tabs loses nothing (TABS-3). */
export interface CommitDraft {
  summary: string;
  description: string;
  amend: boolean;
}

export const EMPTY_DRAFT: CommitDraft = {
  summary: "",
  description: "",
  amend: false,
};

interface CommitDraftsState {
  drafts: Record<string, CommitDraft | undefined>;
  /**
   * Commit with `--no-verify`, per repository. Kept for the session only, so
   * hooks are not skipped for good by a forgotten box.
   */
  skipHooks: Record<string, boolean | undefined>;
  setSkipHooks: (path: string, skip: boolean) => void;
  update: (path: string, change: Partial<CommitDraft>) => void;
  clear: (path: string) => void;
}

export const useCommitDrafts = create<CommitDraftsState>((set) => ({
  drafts: {},
  skipHooks: {},
  setSkipHooks: (path, skip) => {
    set((state) => ({ skipHooks: { ...state.skipHooks, [path]: skip } }));
  },
  update: (path, change) => {
    set((state) => ({
      drafts: {
        ...state.drafts,
        [path]: { ...(state.drafts[path] ?? EMPTY_DRAFT), ...change },
      },
    }));
  },
  clear: (path) => {
    set((state) => ({ drafts: { ...state.drafts, [path]: EMPTY_DRAFT } }));
  },
}));

/**
 * Offers a message for the next commit, e.g. of an applied stash, as the
 * reference does. A message the user already started is never replaced.
 */
export function suggestMessage(path: string, message: string) {
  const text = message.trim();
  const store = useCommitDrafts.getState();
  const draft = store.drafts[path] ?? EMPTY_DRAFT;
  if (!text || draft.summary.trim() || draft.description.trim()) return;
  store.update(path, splitMessage(text));
}

/** The message Git receives: summary, blank line, description. */
export function commitMessage(draft: CommitDraft): string {
  const summary = draft.summary.trim();
  const description = draft.description.trim();
  return description ? `${summary}\n\n${description}` : summary;
}

/** Splits a commit message into summary and description. */
export function splitMessage(
  message: string,
): Pick<CommitDraft, "summary" | "description"> {
  const [summary = "", ...rest] = message.split("\n");
  return { summary, description: rest.join("\n").trim() };
}
