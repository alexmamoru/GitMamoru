import { create } from "zustand";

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

interface WorktreeDialogsState {
  dialogs: Record<string, WorktreeDialog | undefined>;
  open: (path: string, dialog: WorktreeDialog) => void;
  close: (path: string) => void;
}

export const useWorktreeDialogs = create<WorktreeDialogsState>((set) => ({
  dialogs: {},
  open: (path, dialog) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
  },
  close: (path) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
  },
}));
