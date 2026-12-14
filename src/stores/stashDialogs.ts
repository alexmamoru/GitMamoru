import { create } from "zustand";

import type { StashEntry } from "../types/generated/StashEntry";

/** A stash dialog: create one (all changes or some files), or confirm a drop. */
export type StashDialog =
  { kind: "create"; paths: string[] } | { kind: "drop"; entry: StashEntry };

interface StashDialogsState {
  dialogs: Record<string, StashDialog | undefined>;
  open: (path: string, dialog: StashDialog) => void;
  close: (path: string) => void;
}

/** Open stash dialog per repository. */
export const useStashDialogs = create<StashDialogsState>((set) => ({
  dialogs: {},
  open: (path, dialog) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
  },
  close: (path) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
  },
}));
