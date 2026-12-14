import { describe, expect, it } from "vitest";

import { formatRelative } from "./time";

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
