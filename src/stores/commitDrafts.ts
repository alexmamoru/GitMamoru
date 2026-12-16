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
  /**
   * The message the application put in the draft for a merge, cherry-pick
   * or revert, per repository: while the draft still holds it unchanged it
   * belongs to that operation, and goes away with it.
   */
  offered: Record<string, string | undefined>;
  setSkipHooks: (path: string, skip: boolean) => void;
  update: (path: string, change: Partial<CommitDraft>) => void;
  clear: (path: string) => void;
}

export const useCommitDrafts = create<CommitDraftsState>((set) => ({
  drafts: {},
  skipHooks: {},
  offered: {},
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

/** Whether the draft still holds the message offered for an operation, untouched. */
function holdsOffer(path: string): boolean {
  const store = useCommitDrafts.getState();
  const offered = store.offered[path];
  const draft = store.drafts[path] ?? EMPTY_DRAFT;
  return (
    offered !== undefined &&
    commitMessage(draft) === commitMessage({ ...EMPTY_DRAFT, ...splitMessage(offered) })
  );
}

/**
 * Puts the message Git prepared for a merge, cherry-pick or revert in the
 * draft, as the reference does: when the draft is empty, or still holds the
 * message of an earlier operation. A message the user typed is kept.
 */
export function offerOperationMessage(path: string, message: string) {
  const text = message.trim();
  const store = useCommitDrafts.getState();
  const draft = store.drafts[path] ?? EMPTY_DRAFT;
  const empty = !draft.summary.trim() && !draft.description.trim();
  if (!text || !(empty || holdsOffer(path))) return;
  store.update(path, splitMessage(text));
  useCommitDrafts.setState((state) => ({ offered: { ...state.offered, [path]: text } }));
}

/**
 * The operation ended (committed, aborted or finished elsewhere): its
 * message leaves the draft unless the user changed it.
 */
export function withdrawOperationMessage(path: string) {
  const store = useCommitDrafts.getState();
  if (store.offered[path] === undefined) return;
  if (holdsOffer(path)) store.update(path, { summary: "", description: "" });
  useCommitDrafts.setState((state) => ({ offered: { ...state.offered, [path]: undefined } }));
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
