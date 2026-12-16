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
 * The locale dates and times are written in: the system's (LC_TIME), so they
 * look as in the rest of the desktop whatever the interface language. Known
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

/** Full date and time for tooltips. */
export function formatDateTime(seconds: number, language: string): string {
  return new Intl.DateTimeFormat(dateLocale(language), { dateStyle: "medium", timeStyle: "short" }).format(
    seconds * 1000,
  );
}
