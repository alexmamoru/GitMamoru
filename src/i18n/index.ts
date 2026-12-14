import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import type { UserLocaleFile } from "../types/generated/UserLocaleFile";
import en from "./locales/en.json";
import ru from "./locales/ru.json";
import uk from "./locales/uk.json";
import { parseUserLocale } from "./userLocale";

/** Languages shipped with the application. English is the fallback (I18N-3). */
const BUNDLED = ["en", "ru", "uk"] as const;

export interface Language {
  code: string;
  /** The language's own name, e.g. "Deutsch". */
  name: string;
}

function languageName(code: string): string {
  try {
    const name = new Intl.DisplayNames([code], { type: "language" }).of(code);
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : code;
  } catch {
    return code;
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ru: { translation: ru },
    uk: { translation: uk },
  },
  lng: "en",
  fallbackLng: "en",
  // React escapes rendered strings. Translations are never rendered as HTML (I18N-5).
  interpolation: { escapeValue: false },
  returnNull: false,
});

/**
 * Adds user-supplied translations. Bundled languages cannot be replaced.
 * Returns the codes of files that were rejected.
 */
export function registerUserLocales(files: UserLocaleFile[]): string[] {
  const rejected: string[] = [];
  for (const file of files) {
    const strings = (BUNDLED as readonly string[]).includes(file.code) ? null : parseUserLocale(file.content);
    if (strings) i18n.addResourceBundle(file.code, "translation", strings, true, true);
    else rejected.push(file.code);
  }
  return rejected;
}

export function availableLanguages(): Language[] {
  const codes = Object.keys(i18n.store.data);
  return codes.map((code) => ({ code, name: languageName(code) }));
}

export function isAvailableLanguage(code: string): boolean {
  return i18n.hasResourceBundle(code, "translation");
}

export default i18n;
