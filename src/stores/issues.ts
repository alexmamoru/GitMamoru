/**
 * Issues of the GitLab project a repository is linked to (GL-ISS-1..5): the
 * list in the left panel and the one shown in the centre, with its
 * comments. Local work never waits on GitLab (GL-API-9).
 */
import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { Issue } from "../types/generated/Issue";
import type { IssueScope } from "../types/generated/IssueScope";
import type { IssueState } from "../types/generated/IssueState";
import type { Note } from "../types/generated/Note";
import { useHosting } from "./hosting";
import { useTabs } from "./tabs";

export interface IssueList {
  state: IssueState;
  scope: IssueScope;
  items: Issue[];
  next: number | null;
  total: number | null;
  loading: boolean;
  error: AppError | null;
}

export interface IssueDetail {
  issue: Issue | null;
  notes: Note[] | null;
  error: AppError | null;
}

interface IssueStore {
  lists: Record<string, IssueList | undefined>;
  /** The issue shown in the centre of each repository's tab. */
  shown: Record<string, number | undefined>;
  details: Record<string, IssueDetail | undefined>;
  load: (path: string) => Promise<void>;
  more: (path: string) => Promise<void>;
  setFilter: (
    path: string,
    filter: Partial<Pick<IssueList, "state" | "scope">>,
  ) => void;
  show: (path: string, iid: number) => void;
  hide: (path: string) => void;
  loadDetail: (path: string, iid: number) => Promise<void>;
}

export const issueKey = (path: string, iid: number) =>
  `${path}\n${String(iid)}`;

function linkOf(path: string) {
  return useHosting.getState().repos[path]?.link ?? null;
}

const EMPTY: Omit<IssueList, "state" | "scope"> = {
  items: [],
  next: null,
  total: null,
  loading: false,
  error: null,
};

/** Requests per repository; an answer to an older one is dropped. */
const generation = new Map<string, number>();

export const useIssues = create<IssueStore>((set, get) => {
  const patchList = (path: string, change: Partial<IssueList>) => {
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
    if (!link) return;
    const list = get().lists[path];
    const turn = (generation.get(path) ?? 0) + 1;
    generation.set(path, turn);
    patchList(path, { loading: true, error: null });
    try {
      const found = await ipc.hostingIssues(
        link.accountId,
        link.project.id,
        list?.state ?? "opened",
        list?.scope ?? "all",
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

  const patchDetail = (key: string, change: Partial<IssueDetail>) => {
    set((store) => ({
      details: {
        ...store.details,
        [key]: {
          issue: null,
          notes: null,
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
      if (tab) useTabs.getState().setCentre(tab.id, "issue");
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
      const key = issueKey(path, iid);
      patchDetail(key, { error: null });
      try {
        const [issue, notes] = await Promise.all([
          ipc.hostingIssue(link.accountId, link.project.id, iid),
          ipc.hostingIssueNotes(link.accountId, link.project.id, iid),
        ]);
        patchDetail(key, { issue, notes });
      } catch (error) {
        patchDetail(key, { error: toAppError(error) });
      }
    },
  };
});
