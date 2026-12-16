import { describe, expect, it } from "vitest";

import type { UpdateInfo } from "../types/generated/UpdateInfo";
import { isNewer, withUpdate } from "./updates";

const found: UpdateInfo = {
  version: "1.2.0",
  publishedAt: "2026-12-20T10:00:00Z",
  pageUrl: "https://example.org/v1.2.0",
  hasPackage: false,
};

describe("new versions", () => {
  it("compares them by number", () => {
    expect(isNewer("1.10.0", "1.9.9")).toBe(true);
    expect(isNewer("1.2.0", "1.2.0")).toBe(false);
    expect(isNewer("1.1.9", "1.2.0")).toBe(false);
  });

  it("tells each one once, also after its message was deleted", () => {
    const first = withUpdate([], found, 5);
    expect(first?.isNew).toBe(true);
    expect(first?.messages[0]).toMatchObject({
      version: "1.2.0",
      time: 1797760800,
      read: false,
    });
    const deleted = (first?.messages ?? []).map((m) => ({
      ...m,
      deleted: true,
    }));
    expect(withUpdate(deleted, found, 6)).toBeNull();
  });

  it("notices a package uploaded later, without telling again", () => {
    const first = withUpdate([], found, 5)?.messages ?? [];
    const later = withUpdate(first, { ...found, hasPackage: true }, 6);
    expect(later?.isNew).toBe(false);
    expect(later?.messages[0]?.hasPackage).toBe(true);
  });

  it("uses the time it was found when the release has none", () => {
    const messages = withUpdate([], { ...found, publishedAt: null }, 5);
    expect(messages?.messages[0]?.time).toBe(5);
  });
});
