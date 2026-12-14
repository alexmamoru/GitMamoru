import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { RepositoryRecord } from "../types/generated/RepositoryRecord";
import type { RepositorySnapshot } from "../types/generated/RepositorySnapshot";

export type Summary =
  | { status: "loading" }
  | { status: "ready"; snapshot: RepositorySnapshot }
  | { status: "error"; error: AppError };

interface RepositoriesState {
  /** Repositories on the dashboard, most recently opened first. */
  records: RepositoryRecord[];
  /** Dashboard status per repository path. */
  summaries: Record<string, Summary | undefined>;
  load: () => Promise<void>;
  /** Records a repository that was just opened, moving it to the top. */
  remember: (record: RepositoryRecord, snapshot: RepositorySnapshot) => void;
  /** Removes it from the dashboard; files on disk are not touched. */
  forget: (id: number) => Promise<void>;
  /** Reads the status of every listed repository, a few at a time. */
  refreshSummaries: () => Promise<void>;
}

/** Status reads running at the same time when the dashboard refreshes. */
const SUMMARY_CONCURRENCY = 4;

export const useRepositories = create<RepositoriesState>((set, get) => ({
  records: [],
  summaries: {},
  load: async () => {
    set({ records: await ipc.reposList() });
  },
  remember: (record, snapshot) => {
    set((state) => ({
      records: [record, ...state.records.filter((r) => r.id !== record.id)],
      summaries: {
        ...state.summaries,
        [record.path]: { status: "ready", snapshot },
      },
    }));
  },
  forget: async (id) => {
    await ipc.reposForget(id);
    set((state) => ({ records: state.records.filter((r) => r.id !== id) }));
  },
  refreshSummaries: async () => {
    const queue = get().records.map((record) => record.path);
    const setSummary = (path: string, summary: Summary) => {
      set((state) => ({ summaries: { ...state.summaries, [path]: summary } }));
    };
    for (const path of queue) {
      if (!get().summaries[path]) setSummary(path, { status: "loading" });
    }
    const worker = async () => {
      for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
        try {
          setSummary(path, {
            status: "ready",
            snapshot: await ipc.repoSnapshot(path, 0),
          });
        } catch (error) {
          setSummary(path, { status: "error", error: toAppError(error) });
        }
      }
    };
    await Promise.all(Array.from({ length: SUMMARY_CONCURRENCY }, worker));
  },
}));
