import { describe, expect, it } from "vitest";

import { suggestedFolder } from "./WorktreeDialogs";

describe("worktree folder", () => {
  it("is next to the repository, named after the branch", () => {
    expect(suggestedFolder("/work/repo", "feature/login")).toBe(
      "/work/repo-feature-login",
    );
    expect(suggestedFolder("/work/repo/", " fix ")).toBe("/work/repo-fix");
    expect(suggestedFolder("/work/repo", "")).toBe("");
  });
});
