/**
 * Merge requests of the GitLab project a repository is linked to
 * (GL-MR-1, GL-MR-4, GL-MR-5): the list in the left panel and the one shown
 * in the centre. GitLab is asked through the backend; local work never waits
 * on it (GL-API-9).
 */
import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { MergeRequest } from "../types/generated/MergeRequest";
import type { MergeRequestView } from "../types/generated/MergeRequestView";
import type { MrCommit } from "../types/generated/MrCommit";
import type { MrFile } from "../types/generated/MrFile";
import type { MrScope } from "../types/generated/MrScope";
import type { MrState } from "../types/generated/MrState";
import { useGitlab } from "./gitlab";
import { useTabs } from "./tabs";

export interface MrList {
  state: MrState;
  scope: MrScope;
  items: MergeRequest[];
  next: number | null;
  total: number | null;
  loading: boolean;
  error: AppError | null;
}

export interface MrDetail {
  view: MergeRequestView | null;
  commits: MrCommit[] | null;
  files: MrFile[] | null;
  /** Whether the compared commits are in the repository, so diffs can be shown. */
  local: boolean | null;
  error: AppError | null;
}

interface MergeRequestStore {
  lists: Record<string, MrList | undefined>;
  /** The merge request shown in the centre of each repository's tab. */
  shown: Record<string, number | undefined>;
  details: Record<string, MrDetail | undefined>;
  load: (path: string) => Promise<void>;
  more: (path: string) => Promise<void>;
  setFilter: (
    path: string,
    filter: Partial<Pick<MrList, "state" | "scope">>,
  ) => void;
  show: (path: string, iid: number) => void;
  hide: (path: string) => void;
  loadDetail: (path: string, iid: number) => Promise<void>;
  /** Looks again whether the compared commits are here (after a fetch). */
  checkLocal: (path: string, iid: number) => Promise<void>;
}

export const detailKey = (path: string, iid: number) =>
  `${path}\n${String(iid)}`;

function linkOf(path: string) {
  return useGitlab.getState().repos[path]?.link ?? null;
}

const EMPTY: Omit<MrList, "state" | "scope"> = {
  items: [],
  next: null,
  total: null,
  loading: false,
  error: null,
};

/** Requests per repository; an answer to an older one is dropped. */
const generation = new Map<string, number>();

export const useMergeRequests = create<MergeRequestStore>((set, get) => {
  const patchList = (path: string, change: Partial<MrList>) => {
    set((store) => {
      const list = store.lists[path] ?? {
        state: "opened",
        scope: "all",
        ...EMPTY,
      };
      return { lists: { ...store.lists, [path]: { ...list, ...change } } };
    });
  };

  const fetchPage = async (path: string, page: number) => {
    const link = linkOf(path);
    const list = get().lists[path];
    if (!link) return;
    const state = list?.state ?? "opened";
    const scope = list?.scope ?? "all";
    const turn = (generation.get(path) ?? 0) + 1;
    generation.set(path, turn);
    patchList(path, { loading: true, error: null });
    try {
      const found = await ipc.gitlabMergeRequests(
        link.accountId,
        link.project.id,
        state,
        scope,
        "",
        page,
      );
      if (generation.get(path) !== turn) return;
      patchList(path, {
        items:
          page === 1
            ? found.items
            : [...(get().lists[path]?.items ?? []), ...found.items],
        next: found.next,
        total: found.total,
        loading: false,
      });
    } catch (error) {
      if (generation.get(path) !== turn) return;
      patchList(path, { loading: false, error: toAppError(error) });
    }
  };

  const patchDetail = (key: string, change: Partial<MrDetail>) => {
    set((store) => ({
      details: {
        ...store.details,
        [key]: {
          view: null,
          commits: null,
          files: null,
          local: null,
          error: null,
          ...store.details[key],
          ...change,
        },
      },
    }));
  };

  return {
    lists: {},
    shown: {},
    details: {},
    load: (path) => fetchPage(path, 1),
    more: async (path) => {
      const next = get().lists[path]?.next;
      if (next) await fetchPage(path, next);
    },
    setFilter: (path, filter) => {
      patchList(path, { ...filter, ...EMPTY });
      void get().load(path);
    },
    show: (path, iid) => {
      set((store) => ({ shown: { ...store.shown, [path]: iid } }));
      const tab = useTabs.getState().tabs.find((t) => t.path === path);
      if (tab) useTabs.getState().setCentre(tab.id, "mergeRequest");
      void get().loadDetail(path, iid);
    },
    hide: (path) => {
      set((store) => ({ shown: { ...store.shown, [path]: undefined } }));
      const tab = useTabs.getState().tabs.find((t) => t.path === path);
      if (tab) useTabs.getState().setCentre(tab.id, "graph");
    },
    loadDetail: async (path, iid) => {
      const link = linkOf(path);
      if (!link) return;
      const key = detailKey(path, iid);
      const { accountId, project } = link;
      patchDetail(key, { error: null });
      try {
        const [view, commits, files] = await Promise.all([
          ipc.gitlabMergeRequest(accountId, project.id, iid),
          ipc.gitlabMrCommits(accountId, project.id, iid),
          ipc.gitlabMrFiles(accountId, project.id, iid),
        ]);
        patchDetail(key, { view, commits, files });
        await get().checkLocal(path, iid);
      } catch (error) {
        patchDetail(key, { error: toAppError(error) });
      }
    },
    checkLocal: async (path, iid) => {
      const key = detailKey(path, iid);
      const refs = get().details[key]?.view?.details.diffRefs;
      if (!refs) {
        patchDetail(key, { local: false });
        return;
      }
      try {
        const found = await ipc.commitsPresent(path, [
          refs.baseSha,
          refs.headSha,
        ]);
        patchDetail(key, { local: found.every(Boolean) });
      } catch {
        patchDetail(key, { local: false });
      }
    },
  };
});

/** The merge requests whose source branch is `branch` (for graph labels). */
export function mergeRequestsOf(
  list: MrList | undefined,
  branch: string,
): MergeRequest[] {
  return (list?.items ?? []).filter((mr) => mr.sourceBranch === branch);
}
