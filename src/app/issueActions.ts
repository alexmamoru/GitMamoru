/**
 * Changing issues on GitLab (GL-ISS-2..4): each action asks the backend,
 * reports the outcome and reads the issue and the list again.
 */
import { hostingT } from "../features/hosting/useHostingT";
import { createDialogs } from "../stores/dialogs";

import { ipc } from "../services/ipc";
import { changeHosted } from "../stores/hosting";
import { useIssues } from "../stores/issues";
import type { Issue } from "../types/generated/Issue";
import type { IssueFields } from "../types/generated/IssueFields";

/** The issue dialog open for a repository: a new issue or an edit. */
export type IssueDialog = { kind: "create" } | { kind: "edit"; iid: number };

export const useIssueDialogs = createDialogs<IssueDialog>();

const change = <T>(
  path: string,
  iid: number | null,
  work: (account: number, project: string) => Promise<T>,
  done: string | null,
  failed: string,
) =>
  changeHosted(path, work, done, failed, () => {
    const store = useIssues.getState();
    void store.load(path);
    if (iid !== null) void store.loadDetail(path, iid);
  });

export const issueActions = {
  create: async (path: string, fields: IssueFields) => {
    const created = await change<Issue>(
      path,
      null,
      (account, project) => ipc.hostingIssueCreate(account, project, fields),
      hostingT(path)("issues.created"),
      hostingT(path)("issues.createFailed"),
    );
    if (created) useIssues.getState().show(path, created.iid);
    return created;
  },
  update: (path: string, iid: number, fields: IssueFields) =>
    change(
      path,
      iid,
      (account, project) =>
        ipc.hostingIssueUpdate(account, project, iid, fields),
      hostingT(path)("issues.saved"),
      hostingT(path)("issues.saveFailed"),
    ),
  setOpen: (path: string, iid: number, open: boolean) =>
    change(
      path,
      iid,
      (account, project) => ipc.hostingIssueSetOpen(account, project, iid, open),
      hostingT(path)(open ? "issues.reopened" : "issues.closed"),
      hostingT(path)("issues.stateFailed"),
    ),
  comment: (path: string, iid: number, body: string) =>
    change(
      path,
      iid,
      (account, project) => ipc.hostingIssueNoteAdd(account, project, iid, body),
      null,
      hostingT(path)("issues.commentFailed"),
    ),
};
