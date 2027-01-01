import { runningSessions, useAgents } from "../stores/agents";
import { useEditor } from "../stores/editor";
import { disposeTerminal } from "../features/terminal/terminals";
import { useTerminalUi } from "../stores/terminalUi";
import { operationLabel } from "../utils/git";
/**
 * User-level repository actions shared by the dashboard, dialogs, tabs and
 * commands. They combine backend calls with the stores they affect.
 */
import { pickFolder } from "./pickPath";
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import {
  notifyInfo,
  notifySuccess,
  reportError,
} from "../stores/notifications";
import { useGraph } from "../stores/graph";
import { useRepoState } from "../stores/repoState";
import { useRepositories } from "../stores/repositories";
import { useSettings } from "../stores/settings";
import { type RepoTab, type TabUi, activeTab, useTabs } from "../stores/tabs";
import { useProfiles } from "../stores/profiles";
import { useUi } from "../stores/ui";
import { handleSyncTask } from "./syncActions";
import { useAskpass } from "../stores/askpass";
import { useTasks } from "../stores/tasks";
import type { OpenedRepository } from "../types/generated/OpenedRepository";
import type { TaskSnapshot } from "../types/generated/TaskSnapshot";

function startWatching(path: string) {
  ipc.watchStart(path).then(
    (status) => {
      useRepoState
        .getState()
        .setWatch(path, status.partial ? "partial" : "full");
    },
    () => {
      // Not fatal: the tab still works and offers a manual refresh.
      useRepoState.getState().setWatch(path, "off");
    },
  );
}

/** Shows an opened repository: dashboard entry, state, tab and file watch. */
function adopt({ record, snapshot }: OpenedRepository) {
  useRepositories.getState().remember(record);
  const known = useRepoState.getState().repos[record.path]?.snapshot;
  useRepoState.getState().put(record.path, snapshot);
  useTabs.getState().open({
    repoId: record.id,
    path: record.path,
    name: record.name,
  });
  if (!known) startWatching(record.path);
  void useRepoState.getState().refresh(record.path, snapshot);
}

/** Tabs whose repository is being read for the first time. */
const loading = new Set<string>();
/** Repositories changed while their tab was not in front; read when it is. */
const stale = new Set<string>();

/**
 * Reads the repository of a tab. Tabs cost nothing until they are shown for
 * the first time: no Git command, no file watch, no fetch (TABS-7).
 */
export async function loadTab(tab: Pick<RepoTab, "id" | "path">) {
  const { path } = tab;
  if (loading.has(path) || useRepoState.getState().repos[path]?.snapshot)
    return;
  const turn = profileTurn;
  const present = () =>
    turn === profileTurn &&
    useTabs.getState().tabs.some((each) => each.id === tab.id);
  loading.add(path);
  useRepoState.getState().begin(path);
  try {
    const { record, snapshot } = await ipc.repoOpen(path);
    if (!present()) return;
    useRepositories.getState().remember(record);
    useRepoState.getState().put(path, snapshot);
    startWatching(path);
    void useRepoState.getState().refresh(path, snapshot);
  } catch (error) {
    // Shown in the tab, with "Retry".
    if (present()) useRepoState.getState().fail(path, toAppError(error));
  } finally {
    loading.delete(path);
  }
}

/** Reads the tab in front when it is first shown, or changed meanwhile. */
export function followActiveTab(): () => void {
  let shown: string | undefined;
  const follow = () => {
    const tab = activeTab(useTabs.getState());
    if (tab?.id === shown) return;
    shown = tab?.id;
    if (!tab) return;
    if (!useRepoState.getState().repos[tab.path]?.snapshot) void loadTab(tab);
    else if (stale.delete(tab.path))
      void useRepoState.getState().refresh(tab.path);
  };
  follow();
  return useTabs.subscribe(follow);
}

/** The files or branches of an open repository changed on disk. */
export function repositoryChanged(path: string) {
  if (!useRepoState.getState().repos[path]) return;
  if (activeTab(useTabs.getState())?.path === path)
    void useRepoState.getState().refresh(path);
  else stale.add(path);
}

/** Opens the repository containing `path` in a tab. Reports failures. */
export async function openRepository(path: string): Promise<boolean> {
  const from = profileTurn;
  try {
    const opened = await ipc.repoOpen(path);
    // The user has switched profiles meanwhile; it is listed in the former one.
    if (from !== profileTurn) return false;
    adopt(opened);
    return true;
  } catch (error) {
    reportError(toAppError(error), i18n.t("repositories.openFailed", { path }));
    return false;
  }
}

/** Lets the user pick a folder and opens the repository in it. */
export async function pickAndOpenRepository() {
  try {
    const path = await pickFolder(
      i18n.t("dialogs.open.title"),
      useSettings.getState().defaultDirectory,
    );
    if (path) await openRepository(path);
  } catch (error) {
    reportError(toAppError(error));
  }
}

export async function initRepository(
  directory: string,
  initialBranch: string | null,
) {
  const from = profileTurn;
  const opened = await ipc.repoInit(directory, initialBranch);
  if (from === profileTurn) adopt(opened);
}

/** Closes a tab and stops watching its repository. */
/**
 * What would be left unfinished by closing the tab of `path` (TABS-6): a
 * running fetch / pull / push, an operation waiting on conflicts, or files
 * with unresolved conflicts. Translated, one line each.
 */
export function attentionReasons(path: string): string[] {
  const reasons: string[] = [];
  const running = Object.values(useTasks.getState().running).filter(
    (task) => task?.target === path,
  );
  for (const task of running)
    if (task) reasons.push(i18n.t(`tabs.attention.task.${task.kind}`));
  const snapshot = useRepoState.getState().repos[path]?.snapshot;
  const operation = snapshot?.info.operation;
  if (operation)
    reasons.push(
      i18n.t("tabs.attention.operation", {
        operation: operationLabel(operation, i18n.t.bind(i18n)),
      }),
    );
  const worktrees = (
    useRepoState.getState().repos[path]?.worktrees ?? []
  ).map((w) => w.path);
  for (const session of runningSessions(worktrees))
    reasons.push(i18n.t("tabs.attention.agent", { name: session.name }));
  if (useEditor.getState().dirty[path])
    reasons.push(i18n.t("tabs.attention.unsavedEdit"));
  const conflicted = snapshot?.changes?.conflicted ?? 0;
  if (conflicted > 0)
    reasons.push(i18n.t("tabs.attention.conflicts", { count: conflicted }));
  return reasons;
}

/**
 * Closes a tab after asking, unless the user turned the question off. A tab
 * that needs attention always asks, and says why.
 */
export function requestCloseTab(tabId: string) {
  const tab = useTabs.getState().tabs.find((t) => t.id === tabId);
  const attention = tab ? attentionReasons(tab.path).length > 0 : false;
  if (attention || useSettings.getState().confirmCloseTab)
    useUi.getState().setClosingTab(tabId);
  else closeTab(tabId);
}

export function closeTab(tabId: string) {
  const tab = useTabs.getState().tabs.find((t) => t.id === tabId);
  const worktreePaths = tab
    ? (useRepoState.getState().repos[tab.path]?.worktrees ?? []).map(
        (w) => w.path,
      )
    : [];
  useTabs.getState().close(tabId);
  if (!tab) return;
  stale.delete(tab.path);
  useRepoState.getState().drop(tab.path);
  useGraph.getState().close(tab.path);
  // Agent sessions of the repository's worktrees end with it (AGENT-6).
  for (const w of worktreePaths) useAgents.getState().close(w);
  // The terminal of the tab ends with it (TERM-2).
  disposeTerminal(tab.path);
  useTerminalUi.getState().close(tab.path);
  ipc.watchStop(tab.path).catch(() => {
    // The watch ends with the application anyway.
  });
}

export function refreshActiveRepository() {
  const tab = activeTab(useTabs.getState());
  if (!tab) return;
  if (useRepoState.getState().repos[tab.path]?.snapshot)
    void useRepoState.getState().refresh(tab.path);
  // It could not be read before; perhaps it can now.
  else void loadTab(tab);
}

let restored = false;
/** Counts profile switches: work begun before one must not touch the new tabs. */
let profileTurn = 0;
/** The tabs on screen are not the profile's yet; they must not be saved. */
let incomplete = false;

/**
 * Brings back the tabs saved for the profile in use, once per run and after
 * each switch. Each repository is read when its tab is first shown. Needs a
 * usable Git; call again once Git is configured. `ui` is how the tabs looked
 * when the profile was left in this run; its tabs then come back whatever the
 * setting says.
 */
export async function restoreTabs(ui: Record<string, TabUi> | null = null) {
  if (restored) return;
  restored = true;
  if (!ui && !useSettings.getState().rememberTabs) {
    incomplete = false;
    return;
  }
  incomplete = true;
  const turn = profileTurn;
  const saved = await ipc.tabsLoad().catch((error: unknown) => {
    if (turn === profileTurn) incomplete = false;
    throw error;
  });
  if (turn !== profileTurn) return;
  let active: string | null = null;
  for (const { repository, active: front } of saved) {
    const { id, path, name } = repository;
    useTabs.getState().open({ repoId: id, path, name }, false);
    const before = ui?.[path];
    if (before) useTabs.getState().setUi(path, before);
    if (front) active = path;
  }
  incomplete = false;
  const state = useTabs.getState();
  const target = state.tabs.find((t) => t.path === active);
  // Unless the user has already gone somewhere else.
  if (target && state.view.kind === "home") state.activate(target.id);
  else if (target && state.view.kind === "settings")
    useTabs.setState({ beforeSettings: { kind: "repo", tabId: target.id } });
  // Tabs the user opened meanwhile.
  if (state.tabs.length !== saved.length) await saveTabs();
}

/** Saves the open tabs for the profile in use. */
export async function saveTabs() {
  if (incomplete) return;
  const { tabs, view, beforeSettings } = useTabs.getState();
  // In the settings, the tab they were opened from is the current one.
  const current = activeTab({
    tabs,
    view: view.kind === "settings" ? beforeSettings : view,
  });
  await ipc.tabsSave(
    useProfiles.getState().active,
    tabs.map((tab) => tab.repoId),
    current?.repoId ?? null,
  );
}

/** The profile is being left: nothing begun for it may touch the next tabs. */
export function leaveTabs() {
  stale.clear();
  loading.clear();
  profileTurn += 1;
  incomplete = true;
  restored = false;
}

/** Saves the open tabs whenever they change, so the next start restores them. */
export function persistTabs() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return useTabs.subscribe((state, previous) => {
    // A view change without tabs (e.g. visiting the dashboard while Git is
    // unavailable) must not overwrite the saved session with an empty one.
    const changed =
      state.tabs !== previous.tabs ||
      (state.view !== previous.view && state.tabs.length > 0);
    if (!changed) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      saveTabs().catch((error: unknown) => {
        reportError(toAppError(error), i18n.t("notifications.saveFailed"));
      });
    }, 300);
  });
}

/** Clones in progress, by task, and the profile that asked for each. */
const cloneProfiles = new Map<number, number>();

/** Starts a clone; the repository opens when done, in the profile it was asked in. */
export async function cloneRepository(
  url: string,
  directory: string,
  branch: string | null,
) {
  const profile = useProfiles.getState().active;
  cloneProfiles.set(await ipc.repoClone(url, directory, branch), profile);
}

/**
 * A cancelled task kills its Git process, and with it the prompt's client;
 * the backend only notices on its timeout. Close the prompts at once when no
 * task that could have asked is left.
 */
function dropOrphanPrompts() {
  const { queue, remove } = useAskpass.getState();
  if (queue.length === 0) return;
  if (
    Object.values(useTasks.getState().running).some(
      (task) => task !== undefined,
    )
  )
    return;
  for (const request of queue) {
    remove(request.id);
    ipc.askpassAnswer(request.id, null).catch(() => {
      // The prompt already ended on the backend.
    });
  }
}

/** Reacts to background task updates. */
export function handleTaskUpdate(task: TaskSnapshot) {
  useTasks.getState().apply(task);
  dropOrphanPrompts();
  if (handleSyncTask(task)) return;
  if (task.state === "succeeded") {
    notifySuccess(i18n.t("tasks.cloneDone", { path: task.target }));
    const { active } = useProfiles.getState();
    // Cloned for another profile: it waits on that one's dashboard.
    if ((cloneProfiles.get(task.id) ?? active) === active)
      void openRepository(task.target);
  } else if (task.state === "cancelled") {
    notifyInfo(i18n.t("tasks.cloneCancelled", { path: task.target }));
  } else if (task.state === "failed" && task.error) {
    reportError(task.error, i18n.t("tasks.cloneFailed", { path: task.target }));
  }
  if (task.state !== "running") cloneProfiles.delete(task.id);
}
