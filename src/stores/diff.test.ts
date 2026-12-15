import { describe, expect, it } from "vitest";

import type { StatusEntry } from "../types/generated/StatusEntry";
import { diffGone } from "./diff";

const entry = (path: string, change: Partial<StatusEntry>) =>
  ({
    path,
    origPath: null,
    index: null,
    worktree: null,
    conflict: null,
    untracked: false,
    submodule: false,
    ...change,
  });

describe("diffGone", () => {
  it("tells when a file has nothing left on the side its diff shows", () => {
    // Staged whole: the unstaged diff goes, the staged one stays.
    const staged = [entry("a.txt", { index: "modified" })];
    expect(diffGone(staged, "a.txt", "unstaged")).toBe(true);
    expect(diffGone(staged, "a.txt", "staged")).toBe(false);
    // Partly staged: both stay.
    const both = [entry("a.txt", { index: "modified", worktree: "modified" })];
    expect(diffGone(both, "a.txt", "unstaged")).toBe(false);
    // Untracked counts as unstaged; a file gone from the list is gone.
    expect(diffGone([entry("n", { untracked: true })], "n", "unstaged")).toBe(
      false,
    );
    expect(diffGone([], "a.txt", "unstaged")).toBe(true);
  });
});
