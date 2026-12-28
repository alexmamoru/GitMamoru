import { create } from "zustand";

import i18n, { isAvailableLanguage } from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { reportError } from "./notifications";
import { isMac } from "../utils/platform";
import {
  DEFAULT_SETTINGS,
  type Settings,
  decodeSettings,
  storageKey,
} from "./settingsModel";

interface SettingsState extends Settings {
  /** Replaces all settings with the stored ones. Called once at start. */
  hydrate: (stored: Record<string, string>) => void;
  /** Applies a change and saves it. A failed save is reported, not hidden. */
  update: (patch: Partial<Settings>) => void;
  /** Applies a change without saving, e.g. while a panel is being dragged. */
  preview: (patch: Partial<Settings>) => void;
}

/** The theme the title bar was given last (macOS). */
let titleBar: Settings["theme"] | null = null;
/** The interface scale the window was given last; 1 is how it starts. */
let windowScale = 1;

function applyAppearance({ theme, darkPalette, language, uiScale }: Settings) {
  // A stored language whose translation file has been removed falls back to English.
  const effective = isAvailableLanguage(language)
    ? language
    : DEFAULT_SETTINGS.language;
  if (isMac && titleBar !== theme) {
    titleBar = theme;
    ipc.windowTheme(theme === "dark").catch(() => undefined);
  }
  if (windowScale !== uiScale) {
    const previous = windowScale;
    windowScale = uiScale;
    ipc.windowZoom(uiScale).catch(() => {
      windowScale = previous;
    });
  }
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.palette =
    theme === "dark" ? darkPalette : "default";
  document.documentElement.lang = effective;
  if (i18n.language !== effective) void i18n.changeLanguage(effective);
}

export const useSettings = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  hydrate: (stored) => {
    set(decodeSettings(stored));
    applyAppearance(get());
  },
  update: (patch) => {
    set(patch);
    applyAppearance(get());
    for (const name of Object.keys(patch) as (keyof Settings)[]) {
      ipc
        .settingsSet(storageKey(name), JSON.stringify(patch[name]))
        .catch((error: unknown) => {
          reportError(toAppError(error), i18n.t("notifications.saveFailed"));
        });
    }
  },
  preview: (patch) => set(patch),
}));
