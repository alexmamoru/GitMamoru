/** Fetch, pull and push started from the toolbar and menus, and their results. */
import { recordBarrier } from "./undoActions";
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { useGraph } from "../stores/graph";
import {
  notifyInfo,
  notifySuccess,
  notifyWarning,
  reportError,
} from "../stores/notifications";
import { useRepoState } from "../stores/repoState";
import { useRepositories } from "../stores/repositories";
import { useTabs } from "../stores/tabs";
import { useSettings } from "../stores/settings";
import type { PullMode } from "../stores/settingsModel";
import { useSyncDialogs } from "../stores/syncDialogs";
import { useTasks } from "../stores/tasks";
import type { PushRequest } from "../types/generated/PushRequest";
import type { Remote } from "../types/generated/Remote";
import type { TaskSnapshot } from "../types/generated/TaskSnapshot";
import { errorReason } from "../i18n/errorText";
import { shortOid } from "../utils/git";

const SYNC_KINDS = new Set<TaskSnapshot["kind"]>(["fetch", "pull", "push"]);

/** The last push started per repository, to offer a forced retry when it is rejected. */
const lastPush = new Map<string, PushRequest>();

/** What the last pull of each repository started from, to describe its result. */
interface PullStart {
  branch: string;
  upstream: string;
  oid: string;
}
const lastPull = new Map<string, PullStart>();

/** Repositories whose running fetch was started in the background (auto-fetch). */
const backgroundFetches = new Set<string>();
/** Repositories whose last background fetch failed; reported once until one succeeds. */
const backgroundFailed = new Set<string>();

/** The remote of the last fetch per repository; `null` means all remotes. */
const lastFetch = new Map<string, string | null>();

/** Tasks whose result goes to the caller instead of a message, by repository. */
const quiet = new Map<string, (task: TaskSnapshot) => void>();

/**
 * Starts a fetch or pull without messages of its own and waits for its end.
 * `"busy"` when one of the repository is running already.
 */
export function quietTask(
  path: string,
  begin: () => Promise<number>,
): Promise<TaskSnapshot | "busy"> {
  if (quiet.has(path) || syncRunning(useTasks.getState().running, path))
    return Promise.resolve("busy");
  return new Promise((resolve, reject) => {
    // Before it starts: a quick task may end before its id arrives.
    quiet.set(path, resolve);
    begin().catch((error: unknown) => {
      quiet.delete(path);
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      reject(error);
    });
  });
}

/** The message shown after a successful pull, comparing HEAD before and after. */
export function pullMessage(
  start: PullStart | undefined,
  oidAfter: string | null,
  repoName: string,
): string {
  if (!start) return i18n.t("sync.done.pull", { name: repoName });
  if (oidAfter === start.oid) {
    return i18n.t("sync.upToDate", {
      branch: start.branch,
      upstream: start.upstream,
    });
  }
  return i18n.t("sync.pulled", {
    branch: start.branch,
    upstream: start.upstream,
    from: shortOid(start.oid),
    to: shortOid(oidAfter ?? ""),
  });
}

/** Whether a fetch, pull or push of this repository is running. */
export function syncRunning(
  running: Record<number, TaskSnapshot | undefined>,
  path: string,
): boolean {
  return Object.values(running).some(
    (task) => task?.target === path && SYNC_KINDS.has(task.kind),
  );
}

/** Splits `origin/feature` into the remote and the branch, knowing the remote names. */
export function splitRemoteBranch(
  name: string,
  remotes: Remote[],
): { remote: string; branch: string } | null {
  const remote = remotes
    .map((r) => r.name)
    .filter((r) => name.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0];
  return remote ? { remote, branch: name.slice(remote.length + 1) } : null;
}

/** Starts a remote task, unless one is running; `messages` replace its own. */
export async function start(
  path: string,
  task: () => Promise<number>,
  messages?: { success: string; failure: string },
) {
  if (syncRunning(useTasks.getState().running, path)) {
    notifyWarning(i18n.t("sync.busy"));
    return;
  }
  // Before it starts: a quick task may end before its id arrives.
  const before = customMessages.get(path);
  if (messages) customMessages.set(path, messages);
  else customMessages.delete(path);
  try {
    await task();
  } catch (error) {
    // Refused as another one had just begun: that one keeps its messages.
    if (before) customMessages.set(path, before);
    else customMessages.delete(path);
    reportError(toAppError(error), messages?.failure);
  }
}

function pushRequest(path: string, request: PushRequest) {
  lastPush.set(path, request);
  return start(path, () => ipc.remotePush(path, request));
}

export const syncActions = {
  /** Fetches one remote, or all of them. */
  fetch: (path: string, remote: string | null = null) => {
    lastFetch.set(path, remote);
    return start(path, () =>
      ipc.remoteFetch(path, remote, useSettings.getState().fetchPrune),
    );
  },

  /**
   * Fetches all remotes without asking for passwords and without a message on
   * success. Skipped while another fetch, pull or push of the repository runs.
   */
  backgroundFetch: async (path: string) => {
    if (syncRunning(useTasks.getState().running, path)) return;
    backgroundFetches.add(path);
    try {
      await ipc.remoteFetch(
        path,
        null,
        useSettings.getState().fetchPrune,
        false,
      );
    } catch {
      backgroundFetches.delete(path);
    }
  },

  pull: (path: string, mode: PullMode = useSettings.getState().pullMode) => {
    const snapshot = useRepoState.getState().repos[path]?.snapshot;
    if (snapshot && !snapshot.upstream) {
      notifyWarning(i18n.t("sync.noUpstream"));
      return Promise.resolve();
    }
    if (snapshot?.head.kind === "branch" && snapshot.upstream) {
      lastPull.set(path, {
        branch: snapshot.head.name,
        upstream: snapshot.upstream.name,
        oid: snapshot.head.oid,
      });
    } else {
      lastPull.delete(path);
    }
    return start(path, () => ipc.remotePull(path, mode));
  },

  /** Fast-forwards a local branch that is not checked out to its upstream. */
  pullBranch: (path: string, branch: string) => {
    lastPull.delete(path);
    return start(path, () => ipc.remotePullBranch(path, branch));
  },

  /** Pushes `branch` (the current one by default) to its upstream, or asks where to. */
  push: (path: string, branch?: string) => {
    const view = useRepoState.getState().repos[path];
    const head = view?.snapshot?.head;
    const name = branch ?? (head?.kind === "branch" ? head.name : null);
    if (!name) {
      notifyWarning(i18n.t("sync.detached"));
      return Promise.resolve();
    }
    const remotes = view?.remotes ?? [];
    if (remotes.length === 0) {
      notifyWarning(i18n.t("sync.noRemotes"));
      return Promise.resolve();
    }
    const refs = useGraph.getState().graphs[path]?.info?.refs ?? [];
    const local = refs.find((r) => r.kind === "local" && r.name === name);
    const current = head?.kind === "branch" && head.name === name;
    const upstream = current ? view?.snapshot?.upstream : null;
    const upstreamName = current ? upstream?.name : local?.upstream;
    const gone = current ? upstream?.gone : local?.upstreamGone;
    const target =
      upstreamName && !gone ? splitRemoteBranch(upstreamName, remotes) : null;
    if (!target) {
      useSyncDialogs.getState().open(path, { kind: "push", branch: name });
      return Promise.resolve();
    }
    return pushRequest(path, {
      remote: target.remote,
      branch: name,
      remoteBranch: target.branch,
      setUpstream: false,
      force: false,
      lease: null,
    });
  },

  pushRequest,

  deleteRemoteBranch: (path: string, remote: string, branch: string) =>
    start(path, () => ipc.remoteBranchDelete(path, remote, branch), {
      success: i18n.t("sync.deletedRemote", { name: branch, remote }),
      failure: i18n.t("sync.deleteRemoteFailed", { name: branch, remote }),
    }),
};

/**
 * Messages of the running remote task of a repository, when it is not a branch
 * fetch, pull or push, e.g. a tag push.
 */
const customMessages = new Map<string, { success: string; failure: string }>();

/** Reports the end of a fetch, pull or push. Returns `false` for other tasks. */
export function handleSyncTask(task: TaskSnapshot): boolean {
  if (!SYNC_KINDS.has(task.kind)) return false;
  if (task.state === "running") return true;
  const path = task.target;
  const name = path.split("/").pop() ?? path;
  // Not open any more: its tab was closed, or another profile is in use.
  const open = useRepoState.getState().repos[path] !== undefined;
  const refreshed = open
    ? useRepoState.getState().refresh(path)
    : Promise.resolve();
  // Whatever changed on a remote or came from it cannot be undone here.
  if (task.state === "succeeded" && task.kind !== "fetch")
    recordBarrier(path, task.kind === "pull" ? "pull" : "push");
  // Its line on the dashboard, if it has been shown.
  const { summaries, refreshSummaries } = useRepositories.getState();
  if (summaries[path] && useTabs.getState().view.kind === "home")
    refreshSummaries([path]);
  const waiter = quiet.get(path);
  if (waiter) {
    quiet.delete(path);
    waiter(task);
    return true;
  }
  const custom = customMessages.get(path);
  if (custom) {
    customMessages.delete(path);
    if (task.state === "succeeded") notifySuccess(custom.success);
    else if (task.state === "cancelled") notifyInfo(i18n.t("sync.cancelled"));
    else if (task.error) reportError(task.error, custom.failure);
    return true;
  }
  if (task.state === "succeeded" && task.kind === "pull") {
    const before = lastPull.get(path);
    void refreshed.then(() => {
      const head = useRepoState.getState().repos[path]?.snapshot?.head;
      notifySuccess(
        pullMessage(
          open ? before : undefined,
          head && head.kind !== "unborn" ? head.oid : null,
          name,
        ),
      );
    });
  } else if (task.kind === "fetch" && backgroundFetches.delete(path)) {
    // A tag that differs keeps nothing else from coming: no news each time.
    if (task.state === "succeeded" || task.error?.code === "tag_differs")
      backgroundFailed.delete(path);
    else if (task.error && !backgroundFailed.has(path)) {
      backgroundFailed.add(path);
      // A background fetch was not asked for: a warning that goes away, not an error.
      notifyWarning(
        i18n.t("sync.autoFetchFailed", { name }),
        errorReason(task.error),
      );
    }
  } else if (task.state === "succeeded" && task.kind === "fetch") {
    const remote = lastFetch.get(path);
    notifySuccess(
      remote
        ? i18n.t("sync.fetched", { remote })
        : i18n.t("sync.fetchedAll", { name }),
    );
  } else if (task.state === "succeeded") {
    const request = lastPush.get(path);
    notifySuccess(
      request
        ? i18n.t("sync.pushed", {
            branch: request.branch,
            target: `${request.remote}/${request.remoteBranch ?? request.branch}`,
          })
        : i18n.t("sync.done.push", { name }),
    );
  } else if (task.state === "cancelled") {
    notifyInfo(i18n.t("sync.cancelled"));
  } else if (task.kind === "pull" && task.error?.code === "conflict") {
    // Not an error: they wait to be resolved.
    notifyWarning(i18n.t("operations.stoppedOnConflicts"));
  } else if (task.kind === "fetch" && task.error?.code === "tag_differs") {
    // The branches have come all the same.
    notifyWarning(
      i18n.t("sync.fetchedButTags", { name }),
      task.error.detail ?? undefined,
    );
  } else if (task.error) {
    const request = lastPush.get(path);
    if (
      task.kind === "push" &&
      task.error.code === "rejected" &&
      request &&
      !request.force
    ) {
      // A fetch in the background may bring commits while the dialog is open:
      // only what the user sees now may be overwritten.
      const target = `${request.remote}/${request.remoteBranch ?? request.branch}`;
      const shown = useGraph
        .getState()
        .graphs[path]?.info?.refs.find(
          (r) => r.kind === "remote" && r.name === target,
        );
      useSyncDialogs.getState().open(path, {
        kind: "rejected",
        request: { ...request, lease: shown?.oid ?? null },
      });
    } else {
      const pull = task.kind === "pull" ? lastPull.get(path) : undefined;
      reportError(
        task.error,
        pull
          ? i18n.t("sync.pullFailed", {
              branch: pull.branch,
              upstream: pull.upstream,
            })
          : i18n.t(`sync.failed.${task.kind}`, { name }),
      );
    }
  }
  return true;
}
