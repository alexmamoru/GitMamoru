/**
 * Running, retrying and cancelling pipelines and jobs on GitLab (GL-CI-4, 5):
 * each action reports its outcome and reads the pipeline again.
 */
import { hostingT } from "../features/hosting/useHostingT";
import { ipc, toAppError } from "../services/ipc";
import { useHosting } from "../stores/hosting";
import { notifySuccess, reportError } from "../stores/notifications";
import { usePipelines } from "../stores/pipelines";
import type { CiAction } from "../types/generated/CiAction";

function linkOf(path: string) {
  const link = useHosting.getState().repos[path]?.link;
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
      const pipeline = await ipc.hostingPipelineRun(account, project, gitRef);
      if (pipeline) {
        notifySuccess(
          hostingT(path)("pipelines.started", {
            id: pipeline.number ?? pipeline.id,
            ref: gitRef,
          }),
        );
        usePipelines.getState().show(path, pipeline.id);
      } else {
        // GitHub starts workflows without saying which run they became.
        notifySuccess(hostingT(path)("pipelines.startedLater", { ref: gitRef }));
      }
    } catch (error) {
      reportError(toAppError(error), hostingT(path)("pipelines.runFailed"));
    } finally {
      reloadList(path);
    }
  },
  pipeline: async (path: string, id: string, action: CiAction) => {
    try {
      const { account, project } = linkOf(path);
      await ipc.hostingPipelineAction(account, project, id, action);
      notifySuccess(hostingT(path)(`pipelines.done.${action}`));
    } catch (error) {
      reportError(toAppError(error), hostingT(path)("pipelines.actionFailed"));
    } finally {
      void usePipelines.getState().loadDetail(path, id);
      reloadList(path);
    }
  },
  job: async (
    path: string,
    pipeline: string,
    job: string,
    action: CiAction,
  ) => {
    try {
      const { account, project } = linkOf(path);
      await ipc.hostingJobAction(account, project, job, action);
      notifySuccess(hostingT(path)(`pipelines.jobDone.${action}`));
    } catch (error) {
      reportError(toAppError(error), hostingT(path)("pipelines.actionFailed"));
    } finally {
      void usePipelines.getState().loadDetail(path, pipeline);
      reloadList(path);
    }
  },
};
