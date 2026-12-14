/** A translation table: nested objects whose leaves are strings. */
export interface LocaleStrings {
  [key: string]: string | LocaleStrings;
}

const MAX_DEPTH = 8;

function isLocaleStrings(value: unknown, depth: number): value is LocaleStrings {
  if (typeof value !== "object" || value === null || Array.isArray(value) || depth > MAX_DEPTH) return false;
  return Object.values(value).every((child) => typeof child === "string" || isLocaleStrings(child, depth + 1));
}

/**
 * Parses the content of a user-supplied translation file. Returns `null`
 * unless it is a JSON object containing only nested objects and strings, so a
 * translation can carry text and nothing else (I18N-5).
 */
export function parseUserLocale(content: string): LocaleStrings | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  return isLocaleStrings(parsed, 0) ? parsed : null;
}
