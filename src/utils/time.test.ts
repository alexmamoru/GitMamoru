import { describe, expect, it } from "vitest";

import { formatDate, formatDateTime, formatRelative, setDateLocale } from "./time";

const now = 1_800_000_000;

describe("formatRelative", () => {
  it("picks the largest fitting unit", () => {
    expect(formatRelative(now - 30, now, "en")).toBe("this minute");
    expect(formatRelative(now - 5 * 60, now, "en")).toBe("5 minutes ago");
    expect(formatRelative(now - 3 * 3600, now, "en")).toBe("3 hours ago");
    expect(formatRelative(now - 24 * 3600, now, "en")).toBe("yesterday");
    expect(formatRelative(now - 400 * 24 * 3600, now, "en")).toBe("last year");
  });

  it("uses the interface language", () => {
    expect(formatRelative(now - 3 * 3600, now, "ru")).toBe("3 часа назад");
  });
});

describe("formatDateTime", () => {
  it("follows the system's format in numbers only, whatever the interface language", () => {
    setDateLocale("ru-UA");
    const text = formatDateTime(Date.UTC(2026, 11, 7, 7, 43) / 1000, "en");
    expect(formatDate(Date.UTC(2026, 11, 7, 12) / 1000, "en")).toBe("07.12.2026");
    // Day before month, dots, a 24-hour clock; no month name in any language.
    expect(text).toMatch(/^07\.12\.2026, \d{2}:43$/);
    expect(text).not.toMatch(/\p{L}/u);
    setDateLocale(null);
  });
});

