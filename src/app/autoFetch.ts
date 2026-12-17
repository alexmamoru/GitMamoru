/** Background fetch of the repository in front, at the interval chosen in the settings. */
import { useGit } from "../stores/git";
import { useRepoState } from "../stores/repoState";
import { useSettings } from "../stores/settings";
import { activeTab, useTabs } from "../stores/tabs";
import { syncActions } from "./syncActions";

/** How often the interval is checked; fetches never run more often than the setting. */
const TICK_MS = 15_000;

/** When each repository was last fetched in the background. */
const lastRun = new Map<string, number>();

/**
 * Fetches the repository of the tab in front when the interval has passed
 * since its last background fetch: as soon as its remotes are known, when the
 * user comes back to it, and then regularly. Other tabs wait for their turn.
 */
function fetchWhenDue() {
  const minutes = useSettings.getState().autoFetchMinutes;
  if (minutes <= 0 || useGit.getState().state.status !== "ready") return;
  const path = activeTab(useTabs.getState())?.path;
  if (path === undefined) return;
  if ((useRepoState.getState().repos[path]?.remotes?.length ?? 0) === 0) return;
  const now = Date.now();
  if (now - (lastRun.get(path) ?? 0) < minutes * 60_000) return;
  lastRun.set(path, now);
  void syncActions.backgroundFetch(path);
}

/** Starts the background fetch. Returns a function that stops it. */
export function startAutoFetch(): () => void {
  const stop = [
    useTabs.subscribe(fetchWhenDue),
    useRepoState.subscribe(fetchWhenDue),
    useGit.subscribe(fetchWhenDue),
  ];
  fetchWhenDue();
  const timer = setInterval(fetchWhenDue, TICK_MS);
  return () => {
    clearInterval(timer);
    for (const each of stop) each();
  };
}
