import { create } from "zustand";

import type { ResetMode } from "../types/generated/ResetMode";

/** Confirmations of history operations. */
export type OperationDialog =
  | { kind: "reword"; oid: string; label: string }
  | {
      kind: "reset";
      oid: string;
      label: string;
      mode: ResetMode;
      branch: string | null;
    }
  | { kind: "abort"; operation: string }
  | { kind: "interactive"; base: string; label: string; branch: string };

interface OperationDialogsState {
  dialogs: Record<string, OperationDialog | undefined>;
  open: (path: string, dialog: OperationDialog) => void;
  close: (path: string) => void;
}

export const useOperationDialogs = create<OperationDialogsState>((set) => ({
  dialogs: {},
  open: (path, dialog) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
  },
  close: (path) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
  },
}));
