import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { RepoGroup } from "../types/generated/RepoGroup";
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
  /** Dashboard groups, in their order (DASH-3). */
  groups: RepoGroup[];
  load: () => Promise<void>;
  setFavorite: (id: number, favorite: boolean) => Promise<void>;
  setGroup: (id: number, group: number | null) => Promise<void>;
  /** Creates a group (or finds the one with that name) and returns it. */
  createGroup: (name: string) => Promise<RepoGroup>;
  renameGroup: (id: number, name: string) => Promise<void>;
  deleteGroup: (id: number) => Promise<void>;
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
  groups: [],
  load: async () => {
    const [records, groups] = await Promise.all([
      ipc.reposList(),
      ipc.repoGroupsList(),
    ]);
    set({ records, groups });
  },
  setFavorite: async (id, favorite) => {
    await ipc.reposSetFavorite(id, favorite);
    set((state) => ({
      records: state.records.map((r) => (r.id === id ? { ...r, favorite } : r)),
    }));
  },
  setGroup: async (id, group) => {
    await ipc.reposSetGroup(id, group);
    set((state) => ({
      records: state.records.map((r) =>
        r.id === id ? { ...r, groupId: group } : r,
      ),
    }));
  },
  createGroup: async (name) => {
    const group = await ipc.repoGroupCreate(name);
    set((state) => ({
      groups: state.groups.some((g) => g.id === group.id)
        ? state.groups
        : [...state.groups, group],
    }));
    return group;
  },
  renameGroup: async (id, name) => {
    await ipc.repoGroupRename(id, name);
    set((state) => ({
      groups: state.groups.map((g) =>
        g.id === id ? { ...g, name: name.trim() } : g,
      ),
    }));
  },
  deleteGroup: async (id) => {
    await ipc.repoGroupDelete(id);
    set((state) => ({
      groups: state.groups.filter((g) => g.id !== id),
      records: state.records.map((r) =>
        r.groupId === id ? { ...r, groupId: null } : r,
      ),
    }));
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
