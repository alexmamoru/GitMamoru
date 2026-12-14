import { create } from "zustand";

/** A branch dialog waiting for the user, per repository. */
export type BranchDialog =
  /** `start`: commit id or full ref name; `null` for HEAD. */
  | { kind: "create"; start: string | null; startLabel: string | null }
  | { kind: "rename"; name: string }
  | { kind: "delete"; name: string; force: boolean }
  | { kind: "upstream"; branch: string; current: string | null }
  | { kind: "detach"; oid: string };

interface BranchDialogsState {
  dialogs: Record<string, BranchDialog | undefined>;
  open: (path: string, dialog: BranchDialog) => void;
  close: (path: string) => void;
}

export const useBranchDialogs = create<BranchDialogsState>((set) => ({
  dialogs: {},
  open: (path, dialog) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
  },
  close: (path) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
  },
}));
