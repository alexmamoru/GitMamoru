/**
 * CI/CD of the GitLab project a repository is linked to (GL-CI-1..5): the
 * pipelines in the left panel (of the current branch, or all), the one shown
 * in the centre with its jobs, and job logs. Local work never waits on
 * GitLab (GL-API-9).
 */
import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { Pipeline } from "../types/generated/Pipeline";
import type { PipelineView } from "../types/generated/PipelineView";
import { useHosting } from "./hosting";
import { useTabs } from "./tabs";

export interface PipelineList {
  /** Only the checked-out branch's pipelines. */
  currentOnly: boolean;
  /** The branch the list was read for (with `currentOnly`). */
  branch: string | null;
  items: Pipeline[];
  next: number | null;
  loading: boolean;
  error: AppError | null;
}

export interface PipelineDetail {
  view: PipelineView | null;
  error: AppError | null;
}

export interface JobLog {
  text: string | null;
  loading: boolean;
  error: AppError | null;
}

interface PipelineStore {
  lists: Record<string, PipelineList | undefined>;
  /** The pipeline shown in the centre of each repository's tab. */
  shown: Record<string, string | undefined>;
  details: Record<string, PipelineDetail | undefined>;
  /** The job whose log is shown, per repository. */
  job: Record<string, string | undefined>;
  logs: Record<string, JobLog | undefined>;
  load: (path: string, branch: string | null) => Promise<void>;
  more: (path: string) => Promise<void>;
  setCurrentOnly: (path: string, on: boolean, branch: string | null) => void;
  show: (path: string, id: string) => void;
  hide: (path: string) => void;
  loadDetail: (path: string, id: string) => Promise<void>;
  showLog: (path: string, job: string | undefined) => void;
  loadLog: (path: string, job: string) => Promise<void>;
}

export const pipelineKey = (path: string, id: string) =>
  `${path}\n${id}`;

/** Statuses of a pipeline or job that are not finished. */
export const ACTIVE = new Set([
  "created",
  "waiting_for_resource",
  "preparing",
  "pending",
  "running",
  "scheduled",
]);

function linkOf(path: string) {
  return useHosting.getState().repos[path]?.link ?? null;
}

const generation = new Map<string, number>();

export const usePipelines = create<PipelineStore>((set, get) => {
  const patchList = (path: string, change: Partial<PipelineList>) => {
    set((store) => {
      const list = store.lists[path] ?? {
        currentOnly: true,
        branch: null,
        items: [],
        next: null,
        loading: false,
        error: null,
      };
      return { lists: { ...store.lists, [path]: { ...list, ...change } } };
    });
  };

  const fetchPage = async (path: string, page: number) => {
    const link = linkOf(path);
    if (!link) return;
    const list = get().lists[path];
    const branch = list?.currentOnly === false ? null : (list?.branch ?? null);
    const turn = (generation.get(path) ?? 0) + 1;
    generation.set(path, turn);
    patchList(path, { loading: true, error: null });
    try {
      const found = await ipc.hostingPipelines(
        link.accountId,
        link.project.id,
        branch,
        page,
      );
      if (generation.get(path) !== turn) return;
      patchList(path, {
        items:
          page === 1
            ? found.items
            : [...(get().lists[path]?.items ?? []), ...found.items],
        next: found.next,
        loading: false,
      });
    } catch (error) {
      if (generation.get(path) !== turn) return;
      patchList(path, { loading: false, error: toAppError(error) });
    }
  };

  return {
    lists: {},
    shown: {},
    details: {},
    job: {},
    logs: {},
    load: (path, branch) => {
      patchList(path, { branch });
      return fetchPage(path, 1);
    },
    more: async (path) => {
      const next = get().lists[path]?.next;
      if (next) await fetchPage(path, next);
    },
    setCurrentOnly: (path, on, branch) => {
      patchList(path, { currentOnly: on, branch, items: [], next: null });
      void fetchPage(path, 1);
    },
    show: (path, id) => {
      set((store) => ({
        shown: { ...store.shown, [path]: id },
        job: { ...store.job, [path]: undefined },
      }));
      const tab = useTabs.getState().tabs.find((t) => t.path === path);
      if (tab) useTabs.getState().setCentre(tab.id, "pipeline");
      void get().loadDetail(path, id);
    },
    hide: (path) => {
      set((store) => ({ shown: { ...store.shown, [path]: undefined } }));
      const tab = useTabs.getState().tabs.find((t) => t.path === path);
      if (tab) useTabs.getState().setCentre(tab.id, "graph");
    },
    loadDetail: async (path, id) => {
      const link = linkOf(path);
      if (!link) return;
      const key = pipelineKey(path, id);
      try {
        const view = await ipc.hostingPipeline(
          link.accountId,
          link.project.id,
          id,
        );
        set((store) => ({
          details: { ...store.details, [key]: { view, error: null } },
        }));
      } catch (error) {
        set((store) => ({
          details: {
            ...store.details,
            [key]: {
              view: store.details[key]?.view ?? null,
              error: toAppError(error),
            },
          },
        }));
      }
    },
    showLog: (path, job) => {
      set((store) => ({ job: { ...store.job, [path]: job } }));
      if (job !== undefined) void get().loadLog(path, job);
    },
    loadLog: async (path, job) => {
      const link = linkOf(path);
      if (!link) return;
      const key = pipelineKey(path, job);
      set((store) => ({
        logs: {
          ...store.logs,
          [key]: {
            text: store.logs[key]?.text ?? null,
            loading: true,
            error: null,
          },
        },
      }));
      try {
        const text = await ipc.hostingJobLog(
          link.accountId,
          link.project.id,
          get().shown[path] ?? "",
          job,
        );
        set((store) => ({
          logs: { ...store.logs, [key]: { text, loading: false, error: null } },
        }));
      } catch (error) {
        set((store) => ({
          logs: {
            ...store.logs,
            [key]: {
              text: store.logs[key]?.text ?? null,
              loading: false,
              error: toAppError(error),
            },
          },
        }));
      }
    },
  };
});
