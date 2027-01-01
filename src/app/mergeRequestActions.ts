/**
 * Changing merge requests on GitLab (GL-MR-2, 3, 6, 7, 8): each action asks
 * the backend, reports the outcome and reads the merge request and the list
 * again.
 */
import { hostingT } from "../features/hosting/useHostingT";
import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import { useHosting } from "../stores/hosting";
import { useMergeRequests } from "../stores/mergeRequests";
import { syncActions } from "./syncActions";
import { notifySuccess, reportError } from "../stores/notifications";
import type { MergeOptions } from "../types/generated/MergeOptions";
import type { MergeRequest } from "../types/generated/MergeRequest";
import type { MrFields } from "../types/generated/MrFields";
import type { RefInfo } from "../types/generated/RefInfo";

/** The dialog open for a repository: a new merge request, an edit or a merge. */
export type MrDialog =
  | { kind: "create"; source: string | null; target?: string | null }
  | { kind: "edit"; iid: number }
  | { kind: "merge"; iid: number };

interface MrDialogStore {
  dialogs: Record<string, MrDialog | undefined>;
  open: (path: string, dialog: MrDialog) => void;
  close: (path: string) => void;
}

export const useMrDialogs = create<MrDialogStore>((set) => ({
  dialogs: {},
  open: (path, dialog) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
  },
  close: (path) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
  },
}));

function linkOf(path: string) {
  const link = useHosting.getState().repos[path]?.link;
  if (!link) throw new Error("not linked");
  return { account: link.accountId, project: link.project.id };
}

function reload(path: string, iid: number | null) {
  const store = useMergeRequests.getState();
  void store.load(path);
  void store.loadOpen(path);
  if (iid !== null) void store.loadDetail(path, iid);
}

/** Runs one change; returns the merge request GitLab answers with, or null. */
async function change<T>(
  path: string,
  iid: number | null,
  work: (account: number, project: string) => Promise<T>,
  done: string,
  failed: string,
): Promise<T | null> {
  try {
    const { account, project } = linkOf(path);
    const result = await work(account, project);
    notifySuccess(done);
    return result;
  } catch (error) {
    reportError(toAppError(error), failed);
    return null;
  } finally {
    reload(path, iid);
  }
}

export const mergeRequestActions = {
  create: async (path: string, fields: MrFields) => {
    const created = await change<MergeRequest>(
      path,
      null,
      (account, project) => ipc.hostingMrCreate(account, project, fields),
      hostingT(path)("mergeRequests.created"),
      hostingT(path)("mergeRequests.createFailed"),
    );
    if (created) useMergeRequests.getState().show(path, created.iid);
    return created;
  },
  update: (path: string, iid: number, fields: MrFields) =>
    change(
      path,
      iid,
      (account, project) => ipc.hostingMrUpdate(account, project, iid, fields),
      hostingT(path)("mergeRequests.updatedDone"),
      hostingT(path)("mergeRequests.updateFailed"),
    ),
  setOpen: (path: string, iid: number, open: boolean) =>
    change(
      path,
      iid,
      (account, project) => ipc.hostingMrSetOpen(account, project, iid, open),
      hostingT(path)(open ? "mergeRequests.reopened" : "mergeRequests.closed"),
      hostingT(path)("mergeRequests.stateFailed"),
    ),
  approve: (path: string, iid: number, approve: boolean) =>
    change(
      path,
      iid,
      (account, project) => ipc.hostingMrApprove(account, project, iid, approve),
      hostingT(path)(
        approve ? "mergeRequests.approvedDone" : "mergeRequests.unapproved",
      ),
      hostingT(path)("mergeRequests.approveFailed"),
    ),
  merge: async (path: string, iid: number, options: MergeOptions) => {
    const merged = await change(
      path,
      iid,
      (account, project) => ipc.hostingMrMerge(account, project, iid, options),
      hostingT(path)("mergeRequests.merged"),
      hostingT(path)("mergeRequests.mergeFailed"),
    );
    // The merge happened on GitLab: bring it into the graph.
    if (merged) void syncActions.backgroundFetch(path);
    return merged;
  },
};

/**
 * What a merge request from `branch` would lack on `remote`: the whole branch
 * (`"branch"`), its newest commits (`"commits"`), or nothing (`null`).
 */
export function missingOnRemote(
  refs: readonly RefInfo[],
  remote: string,
  branch: string,
): "branch" | "commits" | null {
  const name = `${remote}/${branch}`;
  const there = refs.find((ref) => ref.kind === "remote" && ref.name === name);
  if (!there) return "branch";
  const local = refs.find((ref) => ref.kind === "local" && ref.name === branch);
  if (!local || local.oid === there.oid) return null;
  // Ahead and behind are counted against the upstream. With another upstream,
  // or none, they say nothing about this remote branch: a push tells.
  if (local.upstream === name && local.ahead === 0) return null;
  return "commits";
}

/**
 * Pushes a branch for a merge request: to the linked project's remote, under
 * the same name, and made its upstream. No dialog: one would open beneath
 * the merge request dialog, and where to push is already known.
 */
export function pushForRequest(path: string, branch: string) {
  const remote = useHosting.getState().repos[path]?.link?.remote;
  if (!remote) return syncActions.push(path, branch);
  return syncActions.pushRequest(path, {
    remote,
    branch,
    remoteBranch: null,
    setUpstream: true,
    force: false,
    lease: null,
  });
}

/** "Draft: " in front of the title marks a draft, as GitLab does. */
const DRAFT = /^\s*(\[draft\]|\(draft\)|draft:|draft\s*-)\s*/i;

export function isDraftTitle(title: string): boolean {
  return DRAFT.test(title);
}

export function withDraft(title: string, draft: boolean): string {
  const bare = title.replace(DRAFT, "");
  return draft ? `Draft: ${bare}` : bare;
}
