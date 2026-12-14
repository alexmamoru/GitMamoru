import { create } from "zustand";

import i18n, { type BundledLanguage } from "../i18n";

export type Theme = "dark" | "light";

interface SettingsState {
  theme: Theme;
  language: BundledLanguage;
  setTheme: (theme: Theme) => void;
  setLanguage: (language: BundledLanguage) => void;
}

/**
 * Application settings held in memory. Persistence through the backend
 * `settings` table is added in Phase 1 together with the settings screen.
 */
export const useSettings = create<SettingsState>((set) => ({
  theme: "dark",
  language: "en",
  setTheme: (theme) => {
    document.documentElement.dataset.theme = theme;
    set({ theme });
  },
  setLanguage: (language) => {
    document.documentElement.lang = language;
    void i18n.changeLanguage(language);
    set({ language });
  },
}));
