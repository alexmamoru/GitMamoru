/** Staging, discarding and committing, with refresh and error reporting. */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import {
  notifyInfo,
  notifySuccess,
  reportError,
} from "../stores/notifications";
import type { IgnoreRule } from "../types/generated/IgnoreRule";
import { useRepoState } from "../stores/repoState";
import { recordedDiscard } from "./undoActions";

async function run(
  path: string,
  action: () => Promise<void>,
  failure: string,
): Promise<boolean> {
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
  stage: (path: string, files: string[]) =>
    run(path, () => ipc.stagePaths(path, files), "staging.failed.stage"),
  unstage: (path: string, files: string[]) =>
    run(path, () => ipc.unstagePaths(path, files), "staging.failed.unstage"),
  stageAll: (path: string) =>
    run(path, () => ipc.stageAll(path), "staging.failed.stage"),
  unstageAll: (path: string) =>
    run(path, () => ipc.unstageAll(path), "staging.failed.unstage"),
  discard: (path: string, files: string[]) =>
    run(
      path,
      () => recordedDiscard(path, files, () => ipc.discardPaths(path, files)),
      "staging.failed.discard",
    ),
  ignore: (path: string, rule: IgnoreRule) =>
    run(
      path,
      async () => {
        const line = await ipc.ignoreAdd(path, rule);
        notifySuccess(i18n.t("files.menu.ignored", { line }));
      },
      "files.menu.failed.ignore",
    ),
  /** Ignores several files, each by its own path, with one message. */
  ignoreFiles: (path: string, files: string[]) =>
    run(
      path,
      async () => {
        for (const file of files)
          await ipc.ignoreAdd(path, { kind: "file", path: file });
        notifySuccess(i18n.t("files.multi.ignored", { count: files.length }));
      },
      "files.menu.failed.ignore",
    ),
  remove: (path: string, file: string) =>
    run(path, () => ipc.fileDelete(path, file), "files.menu.failed.delete"),
  /** Opens the file with the default application, or shows its folder. */
  open: async (path: string, file: string, folder: boolean) => {
    try {
      await ipc.fileOpen(path, file, folder);
    } catch (error) {
      reportError(toAppError(error), i18n.t("files.menu.failed.open"));
    }
  },
  /** Opens a folder of the repository in the file manager. */
  openFolder: async (path: string, folder: string) => {
    try {
      await ipc.fileOpen(path, folder, false);
    } catch (error) {
      reportError(toAppError(error), i18n.t("files.menu.failed.openFolder"));
    }
  },
  copyPath: (path: string, file: string) => {
    staging.copyText(
      `${path.replace(/\/+$/, "")}/${file}`,
      i18n.t("files.menu.copied"),
    );
  },
  /** Saves a patch of the changes in some files where the user chooses. */
  savePatch: async (
    path: string,
    files: string[],
    staged: boolean,
    /** What the changes belong to, e.g. a folder; else the only file. */
    subject = files.length === 1 ? files[0] : undefined,
  ) => {
    const name = subject?.split("/").pop() ?? "changes";
    try {
      const saved = await ipc.patchFilesSave(
        path,
        files,
        staged,
        `${name}.patch`,
        i18n.t("graph.patchTitle"),
      );
      if (saved) notifySuccess(i18n.t("graph.patchSaved", { file: saved }));
    } catch (error) {
      reportError(toAppError(error), i18n.t("graph.patchFailed"));
    }
  },
  /** Copies text; if the clipboard is unavailable, shows the text to copy by hand. */
  copyText: (text: string, done: string) => {
    navigator.clipboard.writeText(text).then(
      () => {
        notifySuccess(done);
      },
      () => {
        notifyInfo(text);
      },
    );
  },
};
