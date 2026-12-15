import { runningSessions, useAgents } from "../stores/agents";
import { useEditor } from "../stores/editor";
import { disposeTerminal } from "../features/terminal/terminals";
import { useTerminalUi } from "../stores/terminalUi";
import { operationLabel } from "../utils/git";
/**
 * User-level repository actions shared by the dashboard, dialogs, tabs and
 * commands. They combine backend calls with the stores they affect.
 */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import {
  notifyInfo,
  notifySuccess,
  notifyWarning,
  reportError,
} from "../stores/notifications";
import { useGraph } from "../stores/graph";
import { useRepoState } from "../stores/repoState";
import { useRepositories } from "../stores/repositories";
import { useSettings } from "../stores/settings";
import { activeTab, useTabs } from "../stores/tabs";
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
function adopt({ record, snapshot }: OpenedRepository, activate = true) {
  useRepositories.getState().remember(record, snapshot);
  const known = useRepoState.getState().repos[record.path] !== undefined;
  useRepoState.getState().put(record.path, snapshot);
  useTabs
    .getState()
    .open(
      { repoId: record.id, path: record.path, name: record.name },
      activate,
    );
  if (!known) startWatching(record.path);
  void useRepoState.getState().refresh(record.path);
}

/** Opens the repository containing `path` in a tab. Reports failures. */
export async function openRepository(path: string): Promise<boolean> {
  try {
    adopt(await ipc.repoOpen(path));
    return true;
  } catch (error) {
    reportError(toAppError(error), i18n.t("repositories.openFailed", { path }));
    return false;
  }
}

/** Lets the user pick a folder and opens the repository in it. */
export async function pickAndOpenRepository() {
  try {
    const path = await ipc.pickDirectory(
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
  adopt(await ipc.repoInit(directory, initialBranch));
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
  if (tab) void useRepoState.getState().refresh(tab.path);
}

let restored = false;

/**
 * Reopens the tabs of the previous session, once per run. Repositories that
 * are gone are reported. Needs a usable Git; call again once Git is configured.
 */
export async function restoreTabs() {
  if (restored) return;
  restored = true;
  if (!useSettings.getState().rememberTabs) return;
  const saved = await ipc.tabsLoad();
  const failed: string[] = [];
  let active: string | null = null;
  for (const tab of saved) {
    try {
      const opened = await ipc.repoOpen(tab.repository.path);
      adopt(opened, false);
      if (tab.active) active = opened.record.path;
    } catch {
      failed.push(tab.repository.name);
    }
  }
  const activeTabId = useTabs
    .getState()
    .tabs.find((t) => t.path === active)?.id;
  if (activeTabId) useTabs.getState().activate(activeTabId);
  if (failed.length > 0)
    notifyWarning(
      i18n.t("repositories.restoreFailed", { names: failed.join(", ") }),
    );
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
      const { tabs } = useTabs.getState();
      const current = activeTab(useTabs.getState());
      ipc
        .tabsSave(
          tabs.map((tab) => tab.repoId),
          current?.repoId ?? null,
        )
        .catch((error: unknown) => {
          reportError(toAppError(error), i18n.t("notifications.saveFailed"));
        });
    }, 300);
  });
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
    void openRepository(task.target);
  } else if (task.state === "cancelled") {
    notifyInfo(i18n.t("tasks.cloneCancelled", { path: task.target }));
  } else if (task.state === "failed" && task.error) {
    reportError(task.error, i18n.t("tasks.cloneFailed", { path: task.target }));
  }
}
