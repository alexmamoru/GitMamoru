import { create } from "zustand";

import type { PushRequest } from "../types/generated/PushRequest";

/** A remote dialog waiting for the user, per repository. */
export type SyncDialog =
  /** The branch has no upstream: choose where to push it. */
  | { kind: "push"; branch: string }
  /**
   * The remote refused a push: pull first or overwrite. `request.lease` is the
   * commit of the remote branch shown when the dialog opened.
   */
  | { kind: "rejected"; request: PushRequest }
  /** `name: null` adds a remote. */
  | { kind: "remote"; name: string | null }
  | { kind: "removeRemote"; name: string }
  | { kind: "deleteRemoteBranch"; remote: string; branch: string };

interface SyncDialogsState {
  dialogs: Record<string, SyncDialog | undefined>;
  open: (path: string, dialog: SyncDialog) => void;
  close: (path: string) => void;
}

export const useSyncDialogs = create<SyncDialogsState>((set) => ({
  dialogs: {},
  open: (path, dialog) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
  },
  close: (path) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
  },
}));
