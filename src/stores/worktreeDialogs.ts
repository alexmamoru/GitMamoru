import { createDialogs } from "./dialogs";

import type { Worktree } from "../types/generated/Worktree";

/** A worktree dialog: create one, or confirm a removal. */
export type WorktreeDialog =
  | {
      kind: "create";
      branch: string | null;
    }
  | { kind: "remove"; worktree: Worktree };

export const useWorktreeDialogs = createDialogs<WorktreeDialog>();
