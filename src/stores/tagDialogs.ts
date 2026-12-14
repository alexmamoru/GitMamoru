import { create } from "zustand";

/** A tag dialog of a repository. */
export type TagDialog =
  | { kind: "create"; target: string; targetLabel: string }
  | { kind: "delete"; name: string }
  | { kind: "deleteRemote"; name: string; remote: string }
  | { kind: "details"; name: string };

interface TagDialogsState {
  dialogs: Record<string, TagDialog | undefined>;
  open: (path: string, dialog: TagDialog) => void;
  close: (path: string) => void;
}

export const useTagDialogs = create<TagDialogsState>((set) => ({
  dialogs: {},
  open: (path, dialog) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
  },
  close: (path) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
  },
}));
