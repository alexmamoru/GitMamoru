/**
 * Changing issues on GitLab (GL-ISS-2..4): each action asks the backend,
 * reports the outcome and reads the issue and the list again.
 */
import { create } from "zustand";

import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { useGitlab } from "../stores/gitlab";
import { useIssues } from "../stores/issues";
import { notifySuccess, reportError } from "../stores/notifications";
import type { Issue } from "../types/generated/Issue";
import type { IssueFields } from "../types/generated/IssueFields";

/** The issue dialog open for a repository: a new issue or an edit. */
export type IssueDialog = { kind: "create" } | { kind: "edit"; iid: number };

interface IssueDialogStore {
  dialogs: Record<string, IssueDialog | undefined>;
  open: (path: string, dialog: IssueDialog) => void;
  close: (path: string) => void;
}

export const useIssueDialogs = create<IssueDialogStore>((set) => ({
  dialogs: {},
  open: (path, dialog) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
  },
  close: (path) => {
    set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
  },
}));

async function change<T>(
  path: string,
  iid: number | null,
  work: (account: number, project: number) => Promise<T>,
  done: string | null,
  failed: string,
): Promise<T | null> {
  try {
    const link = useGitlab.getState().repos[path]?.link;
    if (!link) throw new Error("not linked");
    const result = await work(link.accountId, link.project.id);
    if (done) notifySuccess(done);
    return result;
  } catch (error) {
    reportError(toAppError(error), failed);
    return null;
  } finally {
    const store = useIssues.getState();
    void store.load(path);
    if (iid !== null) void store.loadDetail(path, iid);
  }
}

export const issueActions = {
  create: async (path: string, fields: IssueFields) => {
    const created = await change<Issue>(
      path,
      null,
      (account, project) => ipc.gitlabIssueCreate(account, project, fields),
      i18n.t("issues.created"),
      i18n.t("issues.createFailed"),
    );
    if (created) useIssues.getState().show(path, created.iid);
    return created;
  },
  update: (path: string, iid: number, fields: IssueFields) =>
    change(
      path,
      iid,
      (account, project) =>
        ipc.gitlabIssueUpdate(account, project, iid, fields),
      i18n.t("issues.saved"),
      i18n.t("issues.saveFailed"),
    ),
  setOpen: (path: string, iid: number, open: boolean) =>
    change(
      path,
      iid,
      (account, project) => ipc.gitlabIssueSetOpen(account, project, iid, open),
      i18n.t(open ? "issues.reopened" : "issues.closed"),
      i18n.t("issues.stateFailed"),
    ),
  comment: (path: string, iid: number, body: string) =>
    change(
      path,
      iid,
      (account, project) => ipc.gitlabIssueNoteAdd(account, project, iid, body),
      null,
      i18n.t("issues.commentFailed"),
    ),
};
