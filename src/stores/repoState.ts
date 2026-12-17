import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { Remote } from "../types/generated/Remote";
import type { StashEntry } from "../types/generated/StashEntry";
import type { Worktree } from "../types/generated/Worktree";
import type { RepositorySnapshot } from "../types/generated/RepositorySnapshot";

/** What an open repository tab shows, kept per repository path. */
export interface RepoView {
  snapshot: RepositorySnapshot | null;
  remotes: Remote[] | null;
  /** Stashes, newest first. */
  stashes: StashEntry[] | null;
  /** Worktrees, the main one first (WT-1). */
  worktrees: Worktree[] | null;
  /** Last refresh failed; the previous snapshot, if any, is still shown. */
  error: AppError | null;
  refreshing: boolean;
  /** Changes on disk are noticed automatically ("full"), partly, or not at all. */
  watch: "pending" | "full" | "partial" | "off";
}

const EMPTY: RepoView = {
  snapshot: null,
  remotes: null,
  stashes: null,
  worktrees: null,
  error: null,
  refreshing: false,
  watch: "pending",
};

interface RepoStateStore {
  repos: Record<string, RepoView | undefined>;
  /** Stores a snapshot obtained elsewhere, e.g. when the repository was opened. */
  put: (path: string, snapshot: RepositorySnapshot) => void;
  /** The repository is being read for the first time. */
  begin: (path: string) => void;
  /** It could not be read. */
  fail: (path: string, error: AppError) => void;
  setWatch: (path: string, watch: RepoView["watch"]) => void;
  /** Re-reads status and remotes. Calls made while one runs are merged into one more run. */
  /** `fresh` is a snapshot read just now, so the first run need not read it again. */
  refresh: (path: string, fresh?: RepositorySnapshot) => Promise<void>;
  drop: (path: string) => void;
}

const inFlight = new Map<string, { again: boolean }>();

export const useRepoState = create<RepoStateStore>((set, get) => {
  const patch = (path: string, change: Partial<RepoView>) => {
    set((state) => ({
      repos: {
        ...state.repos,
        [path]: { ...(state.repos[path] ?? EMPTY), ...change },
      },
    }));
  };

  return {
    repos: {},
    put: (path, snapshot) => {
      patch(path, { snapshot, error: null });
    },
    begin: (path) => {
      patch(path, { error: null, refreshing: true });
    },
    fail: (path, error) => {
      patch(path, { error, refreshing: false });
    },
    setWatch: (path, watch) => {
      if (get().repos[path]) patch(path, { watch });
    },
    refresh: async (path, fresh) => {
      const running = inFlight.get(path);
      if (running) {
        running.again = true;
        return;
      }
      const marker = { again: false };
      inFlight.set(path, marker);
      patch(path, { refreshing: true });
      try {
        let again = true;
        while (again) {
          marker.again = false;
          const known = fresh;
          fresh = undefined;
          try {
            const [snapshot, remotes, stashes, worktrees] = await Promise.all([
              known ?? ipc.repoSnapshot(path),
              ipc.repoRemotes(path),
              // A bare repository has no stashes; do not fail the refresh for them.
              ipc.stashList(path).catch(() => []),
              ipc.worktreeList(path).catch(() => []),
            ]);
            // The tab may have been closed meanwhile.
            if (get().repos[path])
              patch(path, {
                snapshot,
                remotes,
                stashes,
                worktrees,
                error: null,
              });
          } catch (error) {
            if (get().repos[path]) patch(path, { error: toAppError(error) });
          }
          // Set by calls that arrived while this run was in progress.
          again = inFlight.get(path)?.again ?? false;
        }
      } finally {
        inFlight.delete(path);
        if (get().repos[path]) patch(path, { refreshing: false });
      }
    },
    drop: (path) => {
      set((state) => ({
        repos: Object.fromEntries(
          Object.entries(state.repos).filter(([key]) => key !== path),
        ),
      }));
    },
  };
});

/**
 * Branches checked out in another worktree of the repository, with that
 * worktree's folder (WT-5): Git does not let them be checked out here.
 */
export function branchesInOtherWorktrees(
  worktrees: Worktree[] | null | undefined,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const w of worktrees ?? [])
    if (!w.current && !w.prunable && w.branch) map.set(w.branch, w.path);
  return map;
}
