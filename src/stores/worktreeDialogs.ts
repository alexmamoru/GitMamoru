import { createDialogs } from "./dialogs";

import type { Worktree } from "../types/generated/Worktree";
import type { AgentCommand } from "./settingsModel";

/** A worktree dialog: create one, or confirm a removal. */
export type WorktreeDialog =
  | {
      kind: "create";
      branch: string | null;
      /** Start this agent in the new worktree (AGENT-2). */
      agent?: AgentCommand;
    }
  | { kind: "remove"; worktree: Worktree };

export const useWorktreeDialogs = createDialogs<WorktreeDialog>();
