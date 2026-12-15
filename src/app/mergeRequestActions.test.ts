import { describe, expect, it } from "vitest";

import { isDraftTitle, withDraft } from "./mergeRequestActions";

describe("draft titles", () => {
  it("recognises GitLab's draft prefixes and sets or removes one", () => {
    expect(isDraftTitle("Draft: Fix menu")).toBe(true);
    expect(isDraftTitle("[Draft] Fix menu")).toBe(true);
    expect(isDraftTitle("draft - Fix menu")).toBe(true);
    expect(isDraftTitle("Drafting rules")).toBe(false);
    expect(withDraft("Fix menu", true)).toBe("Draft: Fix menu");
    expect(withDraft("Draft: Fix menu", true)).toBe("Draft: Fix menu");
    expect(withDraft("[Draft] Fix menu", false)).toBe("Fix menu");
  });
});
