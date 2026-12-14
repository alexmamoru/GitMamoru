import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { GitInfo } from "../types/generated/GitInfo";

export type GitState =
  | { status: "loading" }
  | { status: "ready"; info: GitInfo }
  | { status: "error"; error: AppError };

interface GitStore {
  state: GitState;
  load: () => Promise<void>;
  /** Switches the executable (`null`: from PATH). Throws `AppError` and keeps the current one on failure. */
  configure: (executable: string | null) => Promise<void>;
}

export const useGit = create<GitStore>((set) => ({
  state: { status: "loading" },
  load: async () => {
    try {
      set({ state: { status: "ready", info: await ipc.gitInfo() } });
    } catch (error) {
      set({ state: { status: "error", error: toAppError(error) } });
    }
  },
  configure: async (executable) => {
    const info = await ipc.gitConfigure(executable);
    set({ state: { status: "ready", info } });
  },
}));

export const gitReady = (store: GitStore) => store.state.status === "ready";
