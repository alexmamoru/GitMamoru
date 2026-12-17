/** Background fetch of the open repositories at the interval chosen in the settings. */
import { useGit } from "../stores/git";
import { useRepoState } from "../stores/repoState";
import { useSettings } from "../stores/settings";
import { useTabs } from "../stores/tabs";
import { syncActions } from "./syncActions";

/** How often the interval is checked; fetches never run more often than the setting. */
const TICK_MS = 15_000;

/** A repository opened again this soon (a profile switched back) is not fetched at once. */
const REOPENED_MS = 60_000;

const lastRun = new Map<string, number>();
/** Open repositories whose fetch on opening was started or not needed. */
const greeted = new Set<string>();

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

/**
 * Fetches repositories just opened (or restored at start), without waiting
 * for the interval, as soon as their remotes are known. Only with automatic
 * fetching on.
 */
function fetchOpened() {
  if (useSettings.getState().autoFetchMinutes <= 0) return;
  if (useGit.getState().state.status !== "ready") return;
  const repos = useRepoState.getState().repos;
  const now = Date.now();
  for (const path of new Set(useTabs.getState().tabs.map((tab) => tab.path))) {
    if (greeted.has(path) || (repos[path]?.remotes?.length ?? 0) === 0)
      continue;
    greeted.add(path);
    if (now - (lastRun.get(path) ?? 0) < REOPENED_MS) continue;
    lastRun.set(path, now);
    void syncActions.backgroundFetch(path);
  }
}

/** Starts the background fetch timer. Returns a function that stops it. */
export function startAutoFetch(): () => void {
  const unsubscribeTabs = useTabs.subscribe((state) => {
    // A closed repository fetches again when it is opened again.
    const open = new Set(state.tabs.map((tab) => tab.path));
    for (const path of greeted) if (!open.has(path)) greeted.delete(path);
    fetchOpened();
  });
  const unsubscribeRepos = useRepoState.subscribe(fetchOpened);
  const unsubscribeGit = useGit.subscribe(fetchOpened);
  fetchOpened();
  const timer = setInterval(tick, TICK_MS);
  return () => {
    clearInterval(timer);
    unsubscribeTabs();
    unsubscribeRepos();
    unsubscribeGit();
  };
}
