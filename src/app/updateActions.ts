/** Looking for new versions, downloading and installing one (SET-11). */
import i18n from "../i18n";
import { events, ipc, toAppError } from "../services/ipc";
import { notifyInfo, reportError } from "../stores/notifications";
import { useSettings } from "../stores/settings";
import type { UpdateMessage } from "../stores/settingsModel";
import { useUpdates, withUpdate } from "../stores/updates";

/** Time between two checks. */
const CHECK_MS = 60 * 60_000;

/**
 * Asks for a new version; a new one gets a message under the bell and a
 * notice. `asked`: the user asked, so "none" and a failure are told too.
 */
export async function checkForUpdate(asked = false): Promise<void> {
  if (useUpdates.getState().checking) return;
  useUpdates.setState({ checking: true });
  try {
    const found = await ipc.updateCheck();
    if (!found) {
      if (asked) notifyInfo(i18n.t("updates.latest"));
      return;
    }
    const { updateMessages, update } = useSettings.getState();
    const next = withUpdate(
      updateMessages,
      found,
      Math.floor(Date.now() / 1000),
    );
    if (next) update({ updateMessages: next.messages });
    if (asked || next?.isNew)
      notifyInfo(i18n.t("updates.available", { version: found.version }));
    // Asked for again after its message was deleted: shown again.
    if (asked) changeMessage(found.version, { deleted: false });
  } catch (error) {
    if (asked) reportError(toAppError(error), i18n.t("updates.checkFailed"));
  } finally {
    useUpdates.setState({ checking: false });
  }
}

export function changeMessage(version: string, change: Partial<UpdateMessage>) {
  changeAllMessages((m) => (m.version === version ? change : {}));
}

export function changeAllMessages(
  change: (message: UpdateMessage) => Partial<UpdateMessage>,
) {
  const { updateMessages, update } = useSettings.getState();
  update({ updateMessages: updateMessages.map((m) => ({ ...m, ...change(m) })) });
}

export async function downloadUpdate(version: string): Promise<void> {
  if (useUpdates.getState().download?.state === "running") return;
  changeMessage(version, { read: true });
  useUpdates.setState({ download: { state: "running", version, percent: 0 } });
  try {
    const path = await ipc.updateDownload(version);
    useUpdates.setState({ download: { state: "ready", version, path } });
  } catch (error) {
    useUpdates.setState({ download: null });
    reportError(toAppError(error), i18n.t("updates.downloadFailed"));
  }
}

export async function installUpdate(): Promise<void> {
  try {
    await ipc.updateInstall();
  } catch (error) {
    useUpdates.setState({ download: null });
    reportError(toAppError(error), i18n.t("updates.installFailed"));
  }
}

/** Checks now and every hour while the setting is on. */
export function startUpdateChecks() {
  const check = () => {
    if (useSettings.getState().checkUpdates) void checkForUpdate();
  };
  ipc.appInfo().then(
    (info) => {
      useUpdates.setState({ current: info.version });
    },
    () => undefined,
  );
  void events.onUpdateProgress(({ version, received, total }) => {
    const download = useUpdates.getState().download;
    if (download?.state !== "running" || download.version !== version) return;
    const percent = total > 0 ? Math.floor((received / total) * 100) : 0;
    useUpdates.setState({ download: { ...download, percent } });
  });
  check();
  setInterval(check, CHECK_MS);
}
