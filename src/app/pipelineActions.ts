/**
 * Running, retrying and cancelling pipelines and jobs on GitLab (GL-CI-4, 5):
 * each action reports its outcome and reads the pipeline again.
 */
import { hostingT } from "../features/hosting/useHostingT";
import { ipc, toAppError } from "../services/ipc";
import { changeHosted, linkOf } from "../stores/hosting";
import { notifySuccess, reportError } from "../stores/notifications";
import { usePipelines } from "../stores/pipelines";
import type { CiAction } from "../types/generated/CiAction";

/** The list's status icons change with an action. */
function reloadList(path: string) {
  const list = usePipelines.getState().lists[path];
  void usePipelines.getState().load(path, list?.branch ?? null);
}

function reload(path: string, id: string) {
  void usePipelines.getState().loadDetail(path, id);
  reloadList(path);
}

export const pipelineActions = {
  /** Runs a pipeline for a branch or tag and shows it. */
  run: async (path: string, gitRef: string) => {
    try {
      const link = linkOf(path);
      if (!link) throw new Error("not linked");
      const pipeline = await ipc.hostingPipelineRun(
        link.accountId,
        link.project.id,
        gitRef,
      );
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
  pipeline: (path: string, id: string, action: CiAction) =>
    changeHosted(
      path,
      (account, project) =>
        ipc.hostingPipelineAction(account, project, id, action),
      hostingT(path)(`pipelines.done.${action}`),
      hostingT(path)("pipelines.actionFailed"),
      () => {
        reload(path, id);
      },
    ),
  job: (path: string, pipeline: string, job: string, action: CiAction) =>
    changeHosted(
      path,
      (account, project) => ipc.hostingJobAction(account, project, job, action),
      hostingT(path)(`pipelines.jobDone.${action}`),
      hostingT(path)("pipelines.actionFailed"),
      () => {
        reload(path, pipeline);
      },
    ),
};
