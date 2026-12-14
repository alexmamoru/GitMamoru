import { describe, expect, it } from "vitest";

import { commitMessage, splitMessage } from "./commitDrafts";

describe("commit messages", () => {
  it("joins summary and description with a blank line", () => {
    expect(
      commitMessage({ summary: " feat: x ", description: "", amend: false }),
    ).toBe("feat: x");
    expect(
      commitMessage({
        summary: "feat: x",
        description: "\nWhy.\n",
        amend: false,
      }),
    ).toBe("feat: x\n\nWhy.");
  });

  it("splits a message back", () => {
    expect(splitMessage("feat: x\n\nWhy.\nMore.")).toEqual({
      summary: "feat: x",
      description: "Why.\nMore.",
    });
    expect(splitMessage("only")).toEqual({ summary: "only", description: "" });
  });
});
