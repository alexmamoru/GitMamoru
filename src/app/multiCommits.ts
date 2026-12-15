/**
 * Actions on several selected commits, as in the reference: squash, drop,
 * cherry-pick, copy their ids. Squash and drop are interactive rebases built
 * here and run by the backend (MERGE-3).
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
import type { GraphRow } from "../types/generated/GraphRow";
import type { PlanCommit } from "../types/generated/PlanCommit";
import type { RebaseStep } from "../types/generated/RebaseStep";
import { recorded } from "./undoActions";

/**
 * Whether commits (newest first) form one unbroken line: each one's first
 * parent is the next, and none is a merge.
 */
export function isUnbroken(rows: readonly GraphRow[]): boolean {
  return rows.every(
    (row, i) =>
      row.parents.length === 1 &&
      (i === rows.length - 1 || row.parents[0] === rows[i + 1]?.oid),
  );
}

/**
 * The message of squashed commits, as in the reference: the oldest one's
 * title, and the titles of all of them, oldest first, as the description.
 */
export function squashMessage(commits: readonly PlanCommit[]): string {
  const titles = commits.map((commit) => commit.subject.trim()).filter(Boolean);
  const [title] = titles;
  return title ? `${title}\n\n${titles.join("\n")}` : "";
}

/**
 * Rebase steps, oldest first: the chosen commits melded into the oldest of
 * them; the last one brings the combined message.
 */
export function squashSteps(
  plan: readonly PlanCommit[],
  chosen: ReadonlySet<string>,
): RebaseStep[] {
  const picked = plan.filter((commit) => chosen.has(commit.oid));
  const last = picked.at(-1)?.oid;
  const message = squashMessage(picked) || null;
  let first = true;
  return plan.map((commit) => {
    if (!chosen.has(commit.oid))
      return { oid: commit.oid, action: "pick", message: null };
    const action = first ? "pick" : "squash";
    first = false;
    return {
      oid: commit.oid,
      action,
      message: action === "squash" && commit.oid === last ? message : null,
    };
  });
}

/** Rebase steps, oldest first, without the chosen commits. */
export function dropSteps(
  plan: readonly PlanCommit[],
  chosen: ReadonlySet<string>,
): RebaseStep[] {
  return plan.map((commit) => ({
    oid: commit.oid,
    action: chosen.has(commit.oid) ? "drop" : "pick",
    message: null,
  }));
}

/** The parent of the oldest commit (the last one, newest first). */
function baseOf(rows: readonly GraphRow[]): string | null {
  return rows.at(-1)?.parents[0] ?? null;
}

/**
 * Rebase steps, oldest first, with `oid` swapped with its neighbour: the next
 * (newer) commit when moving up, the previous (older) one when moving down.
 */
export function moveSteps(
  plan: readonly PlanCommit[],
  oid: string,
  direction: "up" | "down",
): RebaseStep[] {
  const order = plan.map((commit) => commit.oid);
  const at = order.indexOf(oid);
  const other = direction === "up" ? at + 1 : at - 1;
  if (at < 0 || other < 0 || other >= order.length)
    throw new Error("nothing to swap with");
  [order[at], order[other]] = [order[other] ?? "", order[at] ?? ""];
  return order.map((commit) => ({
    oid: commit,
    action: "pick",
    message: null,
  }));
}

async function rewrite(
  path: string,
  rows: readonly GraphRow[],
  build: (plan: PlanCommit[], chosen: Set<string>) => RebaseStep[],
  done: string,
  failed: string,
  from?: string,
) {
  const base = from ?? baseOf(rows);
  if (!base) {
    notifyInfo(i18n.t("multi.rootCommit"));
    return;
  }
  try {
    const plan = await ipc.rebasePlan(path, base);
    const steps = build(plan, new Set(rows.map((r) => r.oid)));
    const kept = await recorded(
      path,
      "interactiveRebase",
      { onto: base.slice(0, 7) },
      "keep",
      () => ipc.rebaseInteractive(path, base, steps),
    );
    if (kept) notifyWarning(i18n.t("operations.autostashKept"));
    notifySuccess(done);
  } catch (error) {
    const appError = toAppError(error);
    if (appError.code === "conflict")
      notifyWarning(i18n.t("operations.stoppedOnConflicts"));
    else reportError(appError, failed);
  } finally {
    useGraph.getState().clearMulti(path);
    void useRepoState.getState().refresh(path);
  }
}

export const multiCommits = {
  /** Squash into one commit; the commits must form one unbroken line. */
  squash: (path: string, rows: readonly GraphRow[]) =>
    rewrite(
      path,
      rows,
      squashSteps,
      i18n.t("multi.squashed", { count: rows.length }),
      i18n.t("multi.squashFailed"),
    ),
  drop: (path: string, rows: readonly GraphRow[]) =>
    rewrite(
      path,
      rows,
      dropSteps,
      i18n.t("multi.dropped", { count: rows.length }),
      i18n.t("multi.dropFailed"),
    ),
  /**
   * Swaps a commit with its newer neighbour ("up") or its older one ("down")
   * on the current branch, as in the reference.
   */
  move: (
    path: string,
    row: GraphRow,
    direction: "up" | "down",
    /** For "down": the parent of the commit's parent, where the rebase starts. */
    grandparent?: string,
  ) => {
    const base = direction === "up" ? row.parents[0] : grandparent;
    if (!base) {
      notifyInfo(i18n.t("multi.rootCommit"));
      return Promise.resolve();
    }
    return rewrite(
      path,
      [row],
      (plan) => moveSteps(plan, row.oid, direction),
      i18n.t("multi.moved"),
      i18n.t("multi.moveFailed"),
      base,
    );
  },
  /** Applies the commits on the current branch, oldest first. */
  cherryPick: async (
    path: string,
    rows: readonly GraphRow[],
    commit = true,
  ) => {
    const oids = [...rows].reverse().map((r) => r.oid);
    try {
      const kept = commit
        ? await recorded(
            path,
            "cherryPick",
            { commit: i18n.t("multi.commits", { count: oids.length }) },
            "keep",
            () => ipc.opCherryPickMany(path, oids, true),
          )
        : await ipc.opCherryPickMany(path, oids, false);
      if (kept) notifyWarning(i18n.t("operations.autostashKept"));
      notifySuccess(
        i18n.t(commit ? "multi.picked" : "multi.pickedUncommitted", {
          count: oids.length,
        }),
      );
    } catch (error) {
      const appError = toAppError(error);
      if (appError.code === "conflict")
        notifyWarning(i18n.t("operations.stoppedOnConflicts"));
      else reportError(appError, i18n.t("multi.pickFailed"));
    } finally {
      useGraph.getState().clearMulti(path);
      void useRepoState.getState().refresh(path);
    }
  },
};
