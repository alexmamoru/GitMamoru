/**
 * Running, retrying and cancelling pipelines and jobs on GitLab (GL-CI-4, 5):
 * each action reports its outcome and reads the pipeline again.
 */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { useGitlab } from "../stores/gitlab";
import { notifySuccess, reportError } from "../stores/notifications";
import { usePipelines } from "../stores/pipelines";
import type { CiAction } from "../types/generated/CiAction";

function linkOf(path: string) {
  const link = useGitlab.getState().repos[path]?.link;
  if (!link) throw new Error("not linked");
  return { account: link.accountId, project: link.project.id };
}

/** The list's status icons change with an action. */
function reloadList(path: string) {
  const list = usePipelines.getState().lists[path];
  void usePipelines.getState().load(path, list?.branch ?? null);
}

export const pipelineActions = {
  /** Runs a pipeline for a branch or tag and shows it. */
  run: async (path: string, gitRef: string) => {
    try {
      const { account, project } = linkOf(path);
      const pipeline = await ipc.gitlabPipelineRun(account, project, gitRef);
      notifySuccess(
        i18n.t("pipelines.started", { id: pipeline.id, ref: gitRef }),
      );
      usePipelines.getState().show(path, pipeline.id);
    } catch (error) {
      reportError(toAppError(error), i18n.t("pipelines.runFailed"));
    } finally {
      reloadList(path);
    }
  },
  pipeline: async (path: string, id: number, action: CiAction) => {
    try {
      const { account, project } = linkOf(path);
      await ipc.gitlabPipelineAction(account, project, id, action);
      notifySuccess(i18n.t(`pipelines.done.${action}`));
    } catch (error) {
      reportError(toAppError(error), i18n.t("pipelines.actionFailed"));
    } finally {
      void usePipelines.getState().loadDetail(path, id);
      reloadList(path);
    }
  },
  job: async (
    path: string,
    pipeline: number,
    job: number,
    action: CiAction,
  ) => {
    try {
      const { account, project } = linkOf(path);
      await ipc.gitlabJobAction(account, project, job, action);
      notifySuccess(i18n.t(`pipelines.jobDone.${action}`));
    } catch (error) {
      reportError(toAppError(error), i18n.t("pipelines.actionFailed"));
    } finally {
      void usePipelines.getState().loadDetail(path, pipeline);
      reloadList(path);
    }
  },
};
