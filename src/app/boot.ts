import i18n, { registerUserLocales } from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { notifyInfo, reportError } from "../stores/notifications";
import { useSettings } from "../stores/settings";
import { useUi } from "../stores/ui";

let started: Promise<void> | null = null;

async function start(): Promise<void> {
  // Settings are required: without the database the application cannot keep
  // any state, so a failure here is fatal and rejects. Translations are optional.
  const [stored, locales] = await Promise.all([
    ipc.settingsLoad(),
    ipc.localesLoadUser().catch(toAppError),
  ]);

  const ignored: string[] = [];
  if ("files" in locales) {
    useUi.getState().setLocalesDirectory(locales.directory);
    const rejected = registerUserLocales(locales.files);
    ignored.push(...locales.skipped, ...rejected.map((code) => `${code}.json`));
  }
  useSettings.getState().hydrate(stored);

  // Reported after settings are applied so the messages use the chosen language.
  if (!("files" in locales)) reportError(locales, i18n.t("notifications.localesFailed"));
  if (ignored.length > 0) notifyInfo(i18n.t("notifications.localesSkipped", { files: ignored.sort().join(", ") }));
}

/** Loads stored settings and user translations. Safe to call more than once. */
export function boot(): Promise<void> {
  started ??= start();
  return started;
}
