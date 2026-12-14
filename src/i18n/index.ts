import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en.json";
import ru from "./locales/ru.json";

/** Languages shipped with the application. English is the fallback (I18N-3). */
export const BUNDLED_LANGUAGES = { en: "English", ru: "Русский" } as const;
export type BundledLanguage = keyof typeof BUNDLED_LANGUAGES;

export function isBundledLanguage(value: string): value is BundledLanguage {
  return value in BUNDLED_LANGUAGES;
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ru: { translation: ru } },
  lng: "en",
  fallbackLng: "en",
  // React escapes rendered strings. Translations are never rendered as HTML (I18N-5).
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
