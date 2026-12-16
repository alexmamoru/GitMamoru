const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "3 hours ago" for a Unix time in seconds, in the given language. */
export function formatRelative(seconds: number, nowSeconds: number, language: string): string {
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const diff = seconds - nowSeconds;
  const abs = Math.abs(diff);
  for (const [unit, size] of UNITS) {
    if (abs >= size) return format.format(Math.round(diff / size), unit);
  }
  return format.format(0, "minute");
}

/**
 * The locale whose format dates and times follow: the system's (LC_TIME), so
 * they look as in the rest of the desktop. Only numbers are written with it;
 * words stay in the interface language. Known
 * after start; until then, and when the system has none, the language given.
 */
let systemDateLocale: string | null = null;

export function setDateLocale(locale: string | null): void {
  try {
    systemDateLocale = locale && Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0 ? locale : null;
  } catch {
    systemDateLocale = null;
  }
}

export function dateLocale(fallback: string): string {
  return systemDateLocale ?? fallback;
}

/**
 * Full date and time, in numbers only ("07.12.2026, 07:43"): the system's
 * format (order, separators, 24-hour clock) without words, so no month name
 * comes in the system's language instead of the interface's.
 */
export function formatDateTime(seconds: number, language: string): string {
  return new Intl.DateTimeFormat(dateLocale(language), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(seconds * 1000);
}
