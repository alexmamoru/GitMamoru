/** Creating, applying, popping and dropping stashes, with refresh and messages. */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import {
  notifySuccess,
  notifyWarning,
  reportError,
} from "../stores/notifications";
import { useRepoState } from "../stores/repoState";
import { suggestMessage } from "../stores/commitDrafts";
import type { StashEntry } from "../types/generated/StashEntry";
import type { StashRequest } from "../types/generated/StashRequest";

async function run(
  path: string,
  action: () => Promise<void>,
  onError: (error: unknown) => void,
): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (error) {
    onError(error);
    return false;
  } finally {
    void useRepoState.getState().refresh(path);
  }
}

/** Applying a stash that conflicts leaves conflicts to resolve; a pop keeps the stash (STASH-5). */
function reportApply(error: unknown, pop: boolean) {
  const appError = toAppError(error);
  if (appError.code === "conflict") {
    notifyWarning(i18n.t(pop ? "stash.popConflict" : "stash.applyConflict"));
  } else {
    reportError(
      appError,
      i18n.t(pop ? "stash.failed.pop" : "stash.failed.apply"),
    );
  }
}

export const stashActions = {
  /** Stashes all changes, untracked files included: the toolbar button. */
  stashAll: (path: string) =>
    stashActions.push(path, {
      message: null,
      includeUntracked: true,
      paths: [],
    }),

  push: (path: string, request: StashRequest) =>
    run(
      path,
      async () => {
        await ipc.stashPush(path, request);
        notifySuccess(i18n.t("stash.created"));
      },
      (error) => {
        reportError(toAppError(error), i18n.t("stash.failed.create"));
      },
    ),

  apply: (path: string, entry: StashEntry) =>
    run(
      path,
      async () => {
        await ipc.stashApply(path, entry.oid, false);
        suggestMessage(path, entry.message);
        notifySuccess(i18n.t("stash.applied", { name: stashName(entry) }));
      },
      (error) => {
        reportApply(error, false);
        if (toAppError(error).code === "conflict")
          suggestMessage(path, entry.message);
      },
    ),

  pop: (path: string, entry: StashEntry) =>
    run(
      path,
      async () => {
        await ipc.stashPop(path, entry.oid, false);
        suggestMessage(path, entry.message);
        notifySuccess(i18n.t("stash.popped", { name: stashName(entry) }));
      },
      (error) => {
        reportApply(error, true);
        if (toAppError(error).code === "conflict")
          suggestMessage(path, entry.message);
      },
    ),

  /** Pops the newest stash: the toolbar Pop button. */
  popLatest: (path: string) => {
    const latest = useRepoState.getState().repos[path]?.stashes?.[0];
    if (!latest) {
      notifyWarning(i18n.t("stash.none"));
      return Promise.resolve(false);
    }
    return stashActions.pop(path, latest);
  },

  drop: (path: string, entry: StashEntry) =>
    run(
      path,
      async () => {
        await ipc.stashDrop(path, entry.oid);
        notifySuccess(i18n.t("stash.dropped", { name: stashName(entry) }));
      },
      (error) => {
        reportError(toAppError(error), i18n.t("stash.failed.drop"));
      },
    ),
};

/** How a stash is named in messages: its message, or `stash@{n}`. */
export function stashName(entry: StashEntry): string {
  return entry.message || `stash@{${String(entry.index)}}`;
}
