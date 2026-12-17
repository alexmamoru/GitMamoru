import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import { useSettings } from "./settings";
import type { AppError } from "../types/generated/AppError";
import type { RepoGroup } from "../types/generated/RepoGroup";
import type { RepositoryRecord } from "../types/generated/RepositoryRecord";
import type { RepositorySummary } from "../types/generated/RepositorySummary";

export type Summary =
  | { status: "loading" }
  | { status: "ready"; data: RepositorySummary }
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
  remember: (record: RepositoryRecord) => void;
  /** Removes it from the dashboard; files on disk are not touched. */
  forget: (id: number) => Promise<void>;
  /** Empties the recent repositories; they stay on the dashboard. */
  clearRecent: (ids: number[]) => Promise<void>;
  /** Reads the status of the given repositories, a few at a time. */
  refreshSummaries: (paths: readonly string[]) => void;
}

/** Status reads running at the same time when the dashboard refreshes. */
const SUMMARY_CONCURRENCY = 4;
/** Repositories whose status is to be read, and how many reads run. */
const waiting: string[] = [];
let workers = 0;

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
  remember: (record) => {
    set((state) => ({
      records: [record, ...state.records.filter((r) => r.id !== record.id)],
    }));
  },
  forget: async (id) => {
    await ipc.reposForget(id);
    set((state) => ({ records: state.records.filter((r) => r.id !== id) }));
  },
  clearRecent: async (ids) => {
    await ipc.reposClearRecent(ids);
    const cleared = new Set(ids);
    set((state) => ({
      records: state.records.map((r) =>
        cleared.has(r.id) ? { ...r, lastOpenedAt: null } : r,
      ),
    }));
  },
  refreshSummaries: (paths) => {
    const setSummary = (path: string, summary: Summary) => {
      set((state) => ({ summaries: { ...state.summaries, [path]: summary } }));
    };
    const loading: Record<string, Summary> = {};
    for (const path of new Set(paths)) {
      if (!get().summaries[path]) loading[path] = { status: "loading" };
      if (!waiting.includes(path)) waiting.push(path);
    }
    if (Object.keys(loading).length > 0)
      set((state) => ({ summaries: { ...state.summaries, ...loading } }));
    const worker = async () => {
      for (
        let path = waiting.shift();
        path !== undefined;
        path = waiting.shift()
      ) {
        try {
          const wip = useSettings.getState().dashboardWip;
          setSummary(path, {
            status: "ready",
            data: await ipc.repoSummary(path, wip),
          });
        } catch (error) {
          setSummary(path, { status: "error", error: toAppError(error) });
        }
      }
      workers -= 1;
    };
    while (workers < Math.min(SUMMARY_CONCURRENCY, waiting.length)) {
      workers += 1;
      void worker();
    }
  },
}));
