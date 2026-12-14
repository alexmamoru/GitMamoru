/** Background fetch of the open repositories at the interval chosen in the settings. */
import { useGit } from "../stores/git";
import { useRepoState } from "../stores/repoState";
import { useSettings } from "../stores/settings";
import { useTabs } from "../stores/tabs";
import { syncActions } from "./syncActions";

/** How often the interval is checked; fetches never run more often than the setting. */
const TICK_MS = 15_000;

const lastRun = new Map<string, number>();

/** Repositories due for a fetch at `now`. Exported for tests. */
export function dueRepositories(
  paths: readonly string[],
  minutes: number,
  now: number,
  last: ReadonlyMap<string, number>,
): string[] {
  if (minutes <= 0) return [];
  return paths.filter(
    (path) => now - (last.get(path) ?? 0) >= minutes * 60_000,
  );
}

function tick() {
  if (useGit.getState().state.status !== "ready") return;
  const repos = useRepoState.getState().repos;
  // Only repositories that are open, loaded and have a remote.
  const open = [
    ...new Set(useTabs.getState().tabs.map((tab) => tab.path)),
  ].filter((path) => (repos[path]?.remotes?.length ?? 0) > 0);
  const now = Date.now();
  for (const path of dueRepositories(
    open,
    useSettings.getState().autoFetchMinutes,
    now,
    lastRun,
  )) {
    lastRun.set(path, now);
    void syncActions.backgroundFetch(path);
  }
}

/** Starts the background fetch timer. Returns a function that stops it. */
export function startAutoFetch(): () => void {
  // The first fetch waits one interval: opening a repository already shows its state.
  const now = Date.now();
  for (const tab of useTabs.getState().tabs) lastRun.set(tab.path, now);
  const unsubscribe = useTabs.subscribe((state) => {
    for (const tab of state.tabs)
      if (!lastRun.has(tab.path)) lastRun.set(tab.path, Date.now());
  });
  const timer = setInterval(tick, TICK_MS);
  return () => {
    clearInterval(timer);
    unsubscribe();
  };
}
