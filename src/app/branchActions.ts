/** Branch actions used from menus, with refresh and error reporting. */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { notifySuccess, reportError } from "../stores/notifications";
import { useRepoState } from "../stores/repoState";
import { recorded } from "./undoActions";

async function run(
  path: string,
  action: () => Promise<void>,
  failure: string,
  success?: string,
): Promise<boolean> {
  try {
    await action();
    if (success) notifySuccess(success);
    return true;
  } catch (error) {
    const appError = toAppError(error);
    reportError(appError, i18n.t(failure));
    return false;
  } finally {
    void useRepoState.getState().refresh(path);
  }
}

export const branchActions = {
  checkout: (path: string, name: string) =>
    run(
      path,
      () =>
        recorded(path, "checkout", { name }, "keep", () =>
          ipc.branchCheckout(path, name),
        ),
      "branches.failed.checkout",
      i18n.t("branches.switched", { name }),
    ),
  /** `remoteBranch` like `origin/feature`; the local branch gets the name after the remote. */
  checkoutRemote: (path: string, remoteBranch: string, remote: string) => {
    const local = remoteBranch.slice(remote.length + 1);
    return run(
      path,
      () =>
        recorded(path, "checkout", { name: local }, "keep", () =>
          ipc.branchCheckoutRemote(path, remoteBranch, local),
        ),
      "branches.failed.checkout",
      i18n.t("branches.switchedTracking", {
        name: local,
        upstream: remoteBranch,
      }),
    );
  },
  unsetUpstream: (path: string, branch: string) =>
    run(
      path,
      () => ipc.branchSetUpstream(path, branch, null),
      "branches.failed.upstream",
    ),
};
