import { describe, expect, it } from "vitest";

import {
  commitMessage,
  offerOperationMessage,
  splitMessage,
  useCommitDrafts,
  withdrawOperationMessage,
} from "./commitDrafts";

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

describe("messages of operations", () => {
  const path = "/r";
  const draft = () => useCommitDrafts.getState().drafts[path];

  it("leave with their operation unless the user changed them", () => {
    useCommitDrafts.getState().clear(path);
    offerOperationMessage(path, "Merge branch 'a' into b\n");
    expect(draft()?.summary).toBe("Merge branch 'a' into b");
    // The next merge replaces the untouched message of the last one.
    offerOperationMessage(path, "Merge branch 'c' into b");
    expect(draft()?.summary).toBe("Merge branch 'c' into b");
    withdrawOperationMessage(path);
    expect(draft()?.summary).toBe("");
  });

  it("keep what the user typed", () => {
    useCommitDrafts.getState().clear(path);
    offerOperationMessage(path, "Merge branch 'a' into b");
    useCommitDrafts.getState().update(path, { description: "Why." });
    withdrawOperationMessage(path);
    expect(draft()?.description).toBe("Why.");
    offerOperationMessage(path, "Merge branch 'c' into b");
    expect(draft()?.summary).toBe("Merge branch 'a' into b");
  });
});
