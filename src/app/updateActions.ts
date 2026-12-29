/** Looking for new versions, downloading and installing one (SET-11). */
import i18n from "../i18n";
import { events, ipc, toAppError } from "../services/ipc";
import {
  notifyInfo,
  notifyUpdate,
  reportError,
  useNotifications,
} from "../stores/notifications";
import { profileName, useProfiles } from "../stores/profiles";
import { useSettings } from "../stores/settings";
import type { UpdateMessage } from "../stores/settingsModel";
import { useTabs } from "../stores/tabs";
import { useTasks } from "../stores/tasks";
import { useUi } from "../stores/ui";
import { useUpdates, withUpdate } from "../stores/updates";
import { runningShells } from "../features/terminal/terminals";
import { gitReady, useGit } from "../stores/git";
import { parkedAgents } from "./profileActions";
import { attentionReasons, saveTabs } from "./repositoryActions";

/**
 * Time between two checks. GitHub answers 60 requests an hour without an
 * account, for everyone behind the same address, so not much more often.
 */
const CHECK_MS = 10 * 60_000;
/** How often the clock is looked at: a timer stands still while the computer sleeps. */
const TICK_MS = 60_000;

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
    // Asked for again after its message was deleted: shown again.
    if (asked) changeMessage(found.version, { deleted: false });
    if (asked || next?.isNew)
      notifyUpdate(
        found.version,
        i18n.t("updates.available", { version: found.version }),
      );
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
  const next = updateMessages.map((m) => ({ ...m, ...change(m) }));
  update({ updateMessages: next });
  // Its notice goes with a deleted message.
  const { items, dismiss } = useNotifications.getState();
  for (const { id, update: version } of items)
    if (next.some((m) => m.version === version && m.deleted)) dismiss(id);
}

export async function downloadUpdate(version: string): Promise<void> {
  const state = useUpdates.getState().download?.state;
  if (state === "running" || state === "installing") return;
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

/** How often, and how long, the end of an installation is looked for. */
const INSTALLED_MS = 2_000;
const INSTALLED_TRIES = 900;

let watching: ReturnType<typeof setInterval> | undefined;

/**
 * Opens the downloaded package in the system's installer. Once that is done
 * the notice and the message offer a restart.
 */
export async function installUpdate(): Promise<void> {
  const download = useUpdates.getState().download;
  if (download?.state !== "ready") return;
  const { version } = download;
  useUpdates.setState({ download: { ...download, state: "installing" } });
  try {
    await ipc.updateInstall();
    useUpdates.setState({ download });
  } catch (error) {
    const reason = toAppError(error);
    // The password window was closed: the package can still be installed.
    if (reason.code === "cancelled") {
      useUpdates.setState({ download });
      return;
    }
    useUpdates.setState({ download: null });
    reportError(reason, i18n.t("updates.installFailed"));
    return;
  }
  clearInterval(watching);
  let tries = 0;
  watching = setInterval(() => {
    tries += 1;
    if (tries > INSTALLED_TRIES) clearInterval(watching);
    void ipc.updateInstalled(version).then(
      (installed) => {
        if (!installed) return;
        clearInterval(watching);
        if (useUpdates.getState().download?.state === "installed") return;
        useUpdates.setState({ download: { state: "installed", version } });
        // Closed meanwhile, or installed from the message under the bell.
        notifyUpdate(version, i18n.t("updates.available", { version }));
      },
      () => undefined,
    );
  }, INSTALLED_MS);
}

/** What a restart would end, for the question before it. */
function unfinishedWork(): string[] {
  const { tabs } = useTabs.getState();
  const { active, profiles } = useProfiles.getState();
  const open = new Set(tabs.map((tab) => tab.path));
  const tasks = Object.values(useTasks.getState().running).flatMap((task) =>
    task && !open.has(task.target)
      ? [`${task.target}: ${i18n.t(`tabs.attention.task.${task.kind}`)}`]
      : [],
  );
  const shells = runningShells();
  return [
    ...tabs.flatMap((tab) =>
      attentionReasons(tab.path).map((reason) => `${tab.name}: ${reason}`),
    ),
    ...profiles
      .filter((profile) => profile.id !== active)
      .flatMap((profile) =>
        parkedAgents(profile.id).map(
          (name) =>
            `${profileName(profile)}: ${i18n.t("tabs.attention.agent", { name })}`,
        ),
      ),
    ...tasks,
    ...(shells > 0 ? [i18n.t("updates.shells", { count: shells })] : []),
  ];
}

/** Restarts into the installed version; asks first when work would be lost. */
export function requestRestart() {
  const reasons = unfinishedWork();
  if (reasons.length > 0) useUi.getState().setRestartReasons(reasons);
  else void restart();
}

export async function restart(): Promise<void> {
  try {
    if (gitReady(useGit.getState())) await saveTabs();
    await ipc.appRestart();
  } catch (error) {
    reportError(toAppError(error), i18n.t("updates.restartFailed"));
  }
}

/** Checks now and every ten minutes while the setting is on. */
export function startUpdateChecks() {
  let last = Number.NEGATIVE_INFINITY;
  const check = () => {
    const now = Date.now();
    if (!useSettings.getState().checkUpdates) return;
    // A clock set back must not stop the checks.
    if (now >= last && now - last < CHECK_MS) return;
    last = now;
    void checkForUpdate();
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
  setInterval(check, TICK_MS);
}
