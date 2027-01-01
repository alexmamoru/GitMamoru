import i18n, { registerUserLocales } from "../i18n";
import { events, ipc, toAppError } from "../services/ipc";
import { useGit } from "../stores/git";
import { notifyWarning, reportError } from "../stores/notifications";
import { useProfiles } from "../stores/profiles";
import { setTerminalScope } from "../features/terminal/terminals";
import { useRepositories } from "../stores/repositories";
import { useSettings } from "../stores/settings";
import { useTasks } from "../stores/tasks";
import { useUi } from "../stores/ui";
import { useAskpass } from "../stores/askpass";
import { setDateLocale } from "../utils/time";
import { isMac } from "../utils/platform";
import { startAppMenu } from "./appMenu";
import { startAutoFetch } from "./autoFetch";
import { startUpdateChecks } from "./updateActions";
import {
  followActiveTab,
  handleTaskUpdate,
  persistTabs,
  refreshActiveRepository,
  repositoryChanged,
  restoreTabs,
} from "./repositoryActions";

let started: Promise<void> | null = null;

async function start(): Promise<void> {
  // Settings are required: without the database the application cannot keep
  // any state, so a failure here is fatal and rejects. Translations are optional.
  const [stored, locales, dates] = await Promise.all([
    ipc.settingsLoad(),
    ipc.localesLoadUser().catch(toAppError),
    ipc.systemDateLocale().catch(() => null),
  ]);
  // Dates as on the rest of the desktop, whatever the interface language.
  setDateLocale(dates);

  const ignored: string[] = [];
  if ("files" in locales) {
    useUi.getState().setLocalesDirectory(locales.directory);
    const rejected = registerUserLocales(locales.files);
    ignored.push(...locales.skipped, ...rejected.map((code) => `${code}.json`));
  }
  useSettings.getState().hydrate(stored);
  if (isMac) void startAppMenu();

  // Reported after settings are applied so the messages use the chosen language.
  if (!("files" in locales))
    reportError(locales, i18n.t("notifications.localesFailed"));
  if (ignored.length > 0)
    notifyWarning(
      i18n.t("notifications.localesSkipped", {
        files: ignored.sort().join(", "),
      }),
    );

  void ipc.appInfo().then(
    ({ damagedDatabase }) => {
      if (damagedDatabase)
        notifyWarning(
          i18n.t("notifications.databaseDamaged", { file: damagedDatabase }),
        );
    },
    () => undefined,
  );

  await useProfiles.getState().load();
  setTerminalScope(String(useProfiles.getState().active));
  await Promise.all([
    useGit.getState().load(),
    useRepositories.getState().load(),
  ]);

  await Promise.all([
    events.onTaskUpdated(handleTaskUpdate),
    events.onAskpassRequest((request) => {
      useAskpass.getState().add(request);
    }),
    events.onAskpassClosed((id) => {
      useAskpass.getState().remove(id);
    }),
    events.onRepoChanged(({ path }) => {
      repositoryChanged(path);
    }),
  ]);
  followActiveTab();
  // Catches changes the watcher cannot see, e.g. in unwatched directories.
  window.addEventListener("focus", refreshActiveRepository);
  for (const task of await ipc.tasksRunning()) useTasks.getState().apply(task);

  if (useGit.getState().state.status === "ready") {
    await restoreTabs().catch((error: unknown) => {
      reportError(toAppError(error), i18n.t("repositories.restoreError"));
    });
  }
  persistTabs();
  startAutoFetch();
  startUpdateChecks();
}

/** Loads settings, Git, repositories and the previous session. Safe to call more than once. */
export function boot(): Promise<void> {
  started ??= start();
  return started;
}
