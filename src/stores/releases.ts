/**
 * Releases of the GitLab project a repository is linked to (GL-REL-1..3):
 * the list in the left panel, the one shown in the centre and the dialog
 * for a new one.
 */
import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { Release } from "../types/generated/Release";
import { useHosting } from "./hosting";
import { useTabs } from "./tabs";

export interface ReleaseList {
  items: Release[];
  next: number | null;
  loading: boolean;
  error: AppError | null;
}

interface ReleaseStore {
  lists: Record<string, ReleaseList | undefined>;
  /** The release (by tag) shown in the centre of each repository's tab. */
  shown: Record<string, string | undefined>;
  details: Record<string, Release | AppError | undefined>;
  /** The "New release" dialog, with the tag it starts from. */
  dialog: Record<string, { tag: string | null } | undefined>;
  load: (path: string, page?: number) => Promise<void>;
  show: (path: string, tag: string) => void;
  hide: (path: string) => void;
  loadDetail: (path: string, tag: string) => Promise<void>;
  openDialog: (path: string, tag: string | null) => void;
  closeDialog: (path: string) => void;
}

export const releaseKey = (path: string, tag: string) => `${path}\n${tag}`;

export function isRelease(
  value: Release | AppError | undefined,
): value is Release {
  return value !== undefined && "tagName" in value;
}

function linkOf(path: string) {
  return useHosting.getState().repos[path]?.link ?? null;
}

export const useReleases = create<ReleaseStore>((set, get) => ({
  lists: {},
  shown: {},
  details: {},
  dialog: {},
  load: async (path, page = 1) => {
    const link = linkOf(path);
    if (!link) return;
    const patch = (change: Partial<ReleaseList>) => {
      set((store) => ({
        lists: {
          ...store.lists,
          [path]: {
            items: [],
            next: null,
            loading: false,
            error: null,
            ...store.lists[path],
            ...change,
          },
        },
      }));
    };
    patch({ loading: true, error: null });
    try {
      const found = await ipc.hostingReleases(
        link.accountId,
        link.project.id,
        page,
      );
      patch({
        items:
          page === 1
            ? found.items
            : [...(get().lists[path]?.items ?? []), ...found.items],
        next: found.next,
        loading: false,
      });
    } catch (error) {
      patch({ loading: false, error: toAppError(error) });
    }
  },
  show: (path, tag) => {
    set((store) => ({ shown: { ...store.shown, [path]: tag } }));
    const tab = useTabs.getState().tabs.find((t) => t.path === path);
    if (tab) useTabs.getState().setCentre(tab.id, "release");
    void get().loadDetail(path, tag);
  },
  hide: (path) => {
    set((store) => ({ shown: { ...store.shown, [path]: undefined } }));
    const tab = useTabs.getState().tabs.find((t) => t.path === path);
    if (tab) useTabs.getState().setCentre(tab.id, "graph");
  },
  loadDetail: async (path, tag) => {
    const link = linkOf(path);
    if (!link) return;
    const key = releaseKey(path, tag);
    try {
      const release = await ipc.hostingRelease(
        link.accountId,
        link.project.id,
        tag,
      );
      set((store) => ({ details: { ...store.details, [key]: release } }));
    } catch (error) {
      set((store) => ({
        details: { ...store.details, [key]: toAppError(error) },
      }));
    }
  },
  openDialog: (path, tag) => {
    set((store) => ({ dialog: { ...store.dialog, [path]: { tag } } }));
  },
  closeDialog: (path) => {
    set((store) => ({ dialog: { ...store.dialog, [path]: undefined } }));
  },
}));
