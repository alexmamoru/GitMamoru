/** Creating, deleting and pushing tags, with refresh and messages. */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import {
  notifySuccess,
  notifyWarning,
  reportError,
} from "../stores/notifications";
import { useRepoState } from "../stores/repoState";
import { useTasks } from "../stores/tasks";
import type { TagRequest } from "../types/generated/TagRequest";
import { describeTask, syncRunning } from "./syncActions";

/** The refresh notices the changed refs, and the graph reloads with them. */
function reload(path: string) {
  void useRepoState.getState().refresh(path);
}

async function startRemote(
  path: string,
  start: () => Promise<number>,
  success: string,
  failure: string,
) {
  if (syncRunning(useTasks.getState().running, path)) {
    notifyWarning(i18n.t("sync.busy"));
    return;
  }
  try {
    describeTask(await start(), { success, failure });
  } catch (error) {
    reportError(toAppError(error), failure);
  }
}

export const tagActions = {
  /** Creates a tag; throws so the dialog can show the error. */
  create: async (path: string, request: TagRequest) => {
    await ipc.tagCreate(path, request);
    notifySuccess(i18n.t("tags.created", { name: request.name }));
    reload(path);
  },

  delete: async (path: string, name: string) => {
    try {
      await ipc.tagDelete(path, name);
      notifySuccess(i18n.t("tags.deleted", { name }));
    } catch (error) {
      reportError(toAppError(error), i18n.t("tags.failed.delete", { name }));
    } finally {
      reload(path);
    }
  },

  push: (path: string, remote: string, name: string) =>
    startRemote(
      path,
      () => ipc.tagPush(path, remote, name),
      i18n.t("tags.pushed", { name, remote }),
      i18n.t("tags.failed.push", { name, remote }),
    ),

  deleteRemote: (path: string, remote: string, name: string) =>
    startRemote(
      path,
      () => ipc.tagDeleteRemote(path, remote, name),
      i18n.t("tags.deletedRemote", { name, remote }),
      i18n.t("tags.failed.deleteRemote", { name, remote }),
    ),
};
