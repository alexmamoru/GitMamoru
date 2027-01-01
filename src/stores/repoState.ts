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
  /** How often the repository was read; also changes that left no trace count. */
  reads: number;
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
  reads: 0,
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

  /**
   * Stores what was read. What is the same as before keeps its object, so
   * nothing that shows it is drawn or read again.
   */
  const show = (path: string, read: Partial<RepoView>) => {
    const old = get().repos[path];
    // The tab may have been closed meanwhile.
    if (!old) return;
    const change = Object.fromEntries(
      Object.entries(read).filter(
        ([key, value]) =>
          JSON.stringify(old[key as keyof RepoView]) !== JSON.stringify(value),
      ),
    );
    patch(path, read.snapshot ? { ...change, reads: old.reads + 1 } : change);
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
            // Each part is shown as soon as it is read: counting the changes
            // of many worktrees takes longer than reading this one.
            await Promise.all([
              (known ? Promise.resolve(known) : ipc.repoSnapshot(path)).then(
                (snapshot) => {
                  show(path, { snapshot, error: null });
                },
              ),
              ipc.repoRemotes(path).then((remotes) => {
                show(path, { remotes });
              }),
              // A bare repository has no stashes; do not fail the refresh for them.
              ipc
                .stashList(path)
                .catch(() => [])
                .then((stashes) => {
                  show(path, { stashes });
                }),
              ipc
                .worktreeList(path)
                .catch(() => [])
                .then((worktrees) => {
                  show(path, { worktrees });
                }),
            ]);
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
