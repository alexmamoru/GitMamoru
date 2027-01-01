/**
 * Merge requests of the GitLab project a repository is linked to
 * (GL-MR-1, GL-MR-4, GL-MR-5): the list in the left panel and the one shown
 * in the centre. GitLab is asked through the backend; local work never waits
 * on it (GL-API-9).
 */
import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { HeadChanges } from "../types/generated/HeadChanges";
import type { MergeRequest } from "../types/generated/MergeRequest";
import type { MergeRequestView } from "../types/generated/MergeRequestView";
import type { MrCommit } from "../types/generated/MrCommit";
import type { MrFile } from "../types/generated/MrFile";
import type { MrScope } from "../types/generated/MrScope";
import type { MrState } from "../types/generated/MrState";
import { useHosting } from "./hosting";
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
  /**
   * The changes as GitLab shows them by default ("target (HEAD)"): the merge
   * result against the target branch; null when GitLab has none.
   */
  head: HeadChanges | null;
  /** The same merge result made locally, to read its diffs; null if not possible. */
  headTree: string | null;
  /** Whether the compared commits are in the repository, so diffs can be shown. */
  local: boolean | null;
  error: AppError | null;
}

/** The graph asks each time it is shown again, e.g. after closing a diff. */
const OPEN_FRESH_MS = 120_000;
/** When the open merge requests of a repository were read, and for what state. */
const openRead = new Map<string, { state: string | undefined; time: number }>();

interface MergeRequestStore {
  lists: Record<string, MrList | undefined>;
  /** The merge request shown in the centre of each repository's tab. */
  shown: Record<string, number | undefined>;
  details: Record<string, MrDetail | undefined>;
  /**
   * The project's open merge requests whatever the panel shows, for the marks
   * on branches and the links in commit details.
   */
  open: Record<string, MergeRequest[] | undefined>;
  /** With `state`, they are not read again soon for the same one. */
  loadOpen: (path: string, state?: string) => Promise<void>;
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
  return useHosting.getState().repos[path]?.link ?? null;
}

const EMPTY: Omit<MrList, "state" | "scope"> = {
  items: [],
  next: null,
  total: null,
  loading: false,
  error: null,
};

/** Pages of open merge requests read for the branch marks. */
const OPEN_PAGES = 5;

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
      const found = await ipc.hostingMergeRequests(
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
          head: null,
          headTree: null,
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
    open: {},
    loadOpen: async (path, state) => {
      const last = openRead.get(path);
      if (
        state !== undefined &&
        last?.state === state &&
        Date.now() - last.time < OPEN_FRESH_MS
      )
        return;
      const reading = { state: state ?? last?.state, time: Date.now() };
      openRead.set(path, reading);
      const link = linkOf(path);
      if (!link) {
        set((store) => ({ open: { ...store.open, [path]: undefined } }));
        return;
      }
      const all: MergeRequest[] = [];
      try {
        let page: number | null = 1;
        // A few pages are plenty for marking branches.
        for (let n = 0; page !== null && n < OPEN_PAGES; n++) {
          const found = await ipc.hostingMergeRequests(
            link.accountId,
            link.project.id,
            "opened",
            "all",
            "",
            page,
          );
          all.push(...found.items);
          page = found.next;
        }
        set((store) => ({ open: { ...store.open, [path]: all } }));
      } catch {
        // Marks are extra; local work never waits on GitLab (GL-API-9).
        if (openRead.get(path) === reading) openRead.delete(path);
      }
    },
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
          ipc.hostingMergeRequest(accountId, project.id, iid),
          ipc.hostingMrCommits(accountId, project.id, iid),
          ipc.hostingMrFiles(accountId, project.id, iid),
        ]);
        const headSha = view.details.diffRefs?.headSha;
        const head = headSha
          ? await ipc
              .hostingMrHeadFiles(accountId, project.id, iid, headSha)
              .catch(() => null)
          : null;
        patchDetail(key, { view, commits, files, head });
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
      const head = get().details[key]?.head;
      try {
        const found = await ipc.commitsPresent(path, [
          refs.baseSha,
          refs.headSha,
          ...(head ? [head.targetSha] : []),
        ]);
        const headTree =
          head && found.every(Boolean)
            ? await ipc
                .mergePreview(path, head.targetSha, refs.headSha)
                .catch(() => null)
            : null;
        patchDetail(key, {
          local: found[0] === true && found[1] === true,
          headTree,
        });
      } catch {
        patchDetail(key, { local: false, headTree: null });
      }
    },
  };
});

/** Open merge requests by source branch (for graph labels and commit details). */
export function requestsByBranch(
  open: readonly MergeRequest[] | undefined,
): Map<string, MergeRequest[]> {
  const map = new Map<string, MergeRequest[]>();
  for (const mr of open ?? []) {
    const list = map.get(mr.sourceBranch);
    if (list) list.push(mr);
    else map.set(mr.sourceBranch, [mr]);
  }
  return map;
}
