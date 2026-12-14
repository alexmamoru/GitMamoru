/** Staging, discarding and committing, with refresh and error reporting. */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { reportError } from "../stores/notifications";
import { useRepoState } from "../stores/repoState";

async function run(path: string, action: () => Promise<void>, failure: string): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (error) {
    reportError(toAppError(error), i18n.t(failure));
    return false;
  } finally {
    // Show the real state, whether the operation worked or not.
    void useRepoState.getState().refresh(path);
  }
}

export const staging = {
  stage: (path: string, files: string[]) => run(path, () => ipc.stagePaths(path, files), "staging.failed.stage"),
  unstage: (path: string, files: string[]) => run(path, () => ipc.unstagePaths(path, files), "staging.failed.unstage"),
  stageAll: (path: string) => run(path, () => ipc.stageAll(path), "staging.failed.stage"),
  unstageAll: (path: string) => run(path, () => ipc.unstageAll(path), "staging.failed.unstage"),
  discard: (path: string, files: string[]) => run(path, () => ipc.discardPaths(path, files), "staging.failed.discard"),
};
