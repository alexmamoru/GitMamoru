/** Merge, rebase, cherry-pick, revert, reset and the steps of a stopped operation. */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import {
  notifyInfo,
  notifySuccess,
  notifyWarning,
  reportError,
} from "../stores/notifications";
import { useSettings } from "../stores/settings";
import { useRepoState } from "../stores/repoState";
import { recorded } from "./undoActions";
import { shortOid } from "../utils/git";
import { suggestMessage } from "../stores/commitDrafts";
import type { MergeMode } from "../types/generated/MergeMode";
import type { ResetMode } from "../types/generated/ResetMode";
import type { Side } from "../types/generated/Side";
import type { Step } from "../types/generated/Step";

/** A stop on conflicts is not an error: they wait to be resolved. */
export function reportStopped(error: unknown, failure: string) {
  const appError = toAppError(error);
  if (appError.code === "conflict")
    notifyWarning(i18n.t("operations.stoppedOnConflicts"));
  else reportError(appError, failure);
}

/**
 * Runs an operation and reports it. A stop on conflicts is not an error: the
 * operation waits for the conflicts to be resolved, and the user is told so.
 */
async function run(
  path: string,
  action: () => Promise<void>,
  /** The message, or a function giving it once the action is done. */
  success: string | (() => string),
  failure: string,
): Promise<boolean> {
  try {
    await action();
    notifySuccess(typeof success === "string" ? success : success());
    return true;
  } catch (error) {
    reportStopped(error, failure);
    return false;
  } finally {
    void useRepoState.getState().refresh(path);
  }
}

/** After a finished merge: delete *.orig backups when the user asked for it (SET-5f). */
async function cleanOrigFiles(path: string) {
  if (!useSettings.getState().deleteOrigFiles) return;
  try {
    const removed = await ipc.opRemoveOrig(path);
    if (removed.length > 0)
      notifyInfo(i18n.t("operations.origRemoved", { count: removed.length }));
  } catch (error) {
    reportError(toAppError(error), i18n.t("operations.failed.origRemove"));
  }
}

/**
 * Local changes were stashed for the operation but could not be put back:
 * they wait in the working tree with conflicts, and the next commit is
 * offered a message saying where they come from, as in the reference.
 */
function keptHandler(path: string, message: string) {
  return (kept: boolean) => {
    if (!kept) return;
    notifyWarning(i18n.t("operations.autostashKept"));
    suggestMessage(path, message);
  };
}

const current = (path: string) => {
  const head = useRepoState.getState().repos[path]?.snapshot?.head;
  return head?.kind === "branch" || head?.kind === "unborn"
    ? head.name
    : "HEAD";
};

export const operationActions = {
  merge: (
    path: string,
    target: string,
    label: string,
    mode: MergeMode = "noFastForward",
  ) =>
    run(
      path,
      () =>
        recorded(path, "merge", { source: label }, "keep", () =>
          ipc.opMerge(path, target, mode),
        )
          .then(
            keptHandler(
              path,
              i18n.t("operations.autostashMerge", {
                source: label,
                target: current(path),
              }),
            ),
          )
          .then(() => cleanOrigFiles(path)),
      i18n.t("operations.merged", { source: label, target: current(path) }),
      i18n.t("operations.failed.merge", { source: label }),
    ),

  /** Moves the current branch forward to `target`; refused when it is not ahead. */
  fastForward: (path: string, target: string, label: string) =>
    run(
      path,
      () =>
        recorded(path, "fastForward", { target: label }, "keep", () =>
          ipc.opMerge(path, target, "fastForwardOnly"),
        ).then(
          keptHandler(
            path,
            i18n.t("operations.autostashMerge", {
              source: label,
              target: current(path),
            }),
          ),
        ),
      i18n.t("operations.fastForwarded", {
        branch: current(path),
        target: label,
      }),
      i18n.t("operations.failed.fastForward", {
        branch: current(path),
        target: label,
      }),
    ),

  /**
   * Fast-forwards a branch that is not checked out to the checked-out one,
   * as the reference's "Fast-forward prod to <current>".
   */
  fastForwardBranch: (path: string, branch: string, to: string) =>
    run(
      path,
      () => ipc.branchFastForward(path, branch, to),
      i18n.t("operations.fastForwarded", { branch, target: to }),
      i18n.t("operations.failed.fastForward", { branch, target: to }),
    ),

  rebase: (path: string, onto: string, label: string) => {
    const branch = current(path);
    return run(
      path,
      () =>
        recorded(path, "rebase", { onto: label }, "keep", () =>
          ipc.opRebase(path, onto),
        ).then(
          keptHandler(
            path,
            i18n.t("operations.autostashRebase", { branch, onto: label }),
          ),
        ),
      i18n.t("operations.rebased", { branch, onto: label }),
      i18n.t("operations.failed.rebase", { branch, onto: label }),
    );
  },

  /**
   * Applies a commit on the current branch. With `commit` false its changes
   * are left in the working tree, unstaged, and nothing is recorded for
   * undo (there is no commit to take back).
   */
  cherryPick: (
    path: string,
    oid: string,
    label: string,
    mergeCommit: boolean,
    commit = true,
  ) =>
    run(
      path,
      () =>
        (commit
          ? recorded(path, "cherryPick", { commit: label }, "keep", () =>
              ipc.opCherryPick(path, oid, mergeCommit, true),
            )
          : ipc.opCherryPick(path, oid, mergeCommit, false)
        ).then(
          keptHandler(
            path,
            i18n.t("operations.autostashCherryPick", { commit: shortOid(oid) }),
          ),
        ),
      i18n.t(commit ? "operations.picked" : "operations.pickedUncommitted", {
        commit: label,
      }),
      i18n.t("operations.failed.cherryPick", { commit: label }),
    ),

  revert: (path: string, oid: string, label: string, mergeCommit: boolean) =>
    run(
      path,
      () =>
        recorded(path, "revert", { commit: label }, "keep", () =>
          ipc.opRevert(path, oid, mergeCommit),
        ).then(
          keptHandler(
            path,
            i18n.t("operations.autostashRevert", { commit: shortOid(oid) }),
          ),
        ),
      i18n.t("operations.reverted", { commit: label }),
      i18n.t("operations.failed.revert", { commit: label }),
    ),

  reset: (path: string, oid: string, label: string, mode: ResetMode) =>
    run(
      path,
      () =>
        recorded(
          path,
          "reset",
          { commit: label },
          // Undoing puts the index back as it was; a hard reset also the files.
          mode === "hard" ? "keep" : mode,
          () => ipc.opReset(path, oid, mode),
        ),
      i18n.t("operations.reset", { branch: current(path), commit: label }),
      i18n.t("operations.failed.reset"),
    ),

  step: (path: string, step: Step) => {
    const kind = useRepoState.getState().repos[path]?.snapshot?.info.operation?.kind;
    // After Continue or Skip the operation may be over: say so, not "continued".
    let finished = false;
    return run(
      path,
      () =>
        ipc.opStep(path, step).then(async (kept) => {
          if (kept) {
            // Changes stashed before the operation came back with conflicts;
            // the stash keeps them and names them.
            notifyWarning(i18n.t("operations.autostashKept"));
            await useRepoState.getState().refresh(path);
            const stash = useRepoState.getState().repos[path]?.stashes?.[0];
            if (stash) suggestMessage(path, stash.message);
          }
          if (step !== "abort") await cleanOrigFiles(path);
          await useRepoState.getState().refresh(path);
          finished =
            !useRepoState.getState().repos[path]?.snapshot?.info.operation;
        }),
      () =>
        step !== "abort" && finished && kind && kind !== "bisect"
          ? i18n.t(`operations.finished.${kind}`)
          : i18n.t(`operations.steps.${step}`),
      i18n.t(`operations.failed.${step}`),
    );
  },

  /** Keeps one side of a conflicted file and marks it resolved. */
  take: (path: string, file: string, side: Side) =>
    run(
      path,
      () => ipc.conflictTake(path, file, side),
      i18n.t("conflicts.resolved", { file }),
      i18n.t("conflicts.failed", { file }),
    ),

  /** Saves edited text of a conflicted file and marks it resolved. */
  save: (path: string, file: string, content: string) =>
    run(
      path,
      () => ipc.conflictSave(path, file, content),
      i18n.t("conflicts.resolved", { file }),
      i18n.t("conflicts.failed", { file }),
    ),
};
