import { describe, expect, it } from "vitest";

import type { StatusEntry } from "../types/generated/StatusEntry";
import { diffGone, pathsFor } from "./diff";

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

describe("pathsFor", () => {
  const moved = entry("new/a", { worktree: "renamed", origPath: "old/a" });
  it("gives both names of a file moved on that side", () => {
    expect(pathsFor([moved, entry("b", {})], "unstaged")).toEqual([
      "new/a",
      "old/a",
      "b",
    ]);
  });
  it("gives one name on the other side, where the old one is unknown", () => {
    expect(pathsFor([moved], "staged")).toEqual(["new/a"]);
    const staged = entry("new/a", {
      index: "renamed",
      worktree: "modified",
      origPath: "old/a",
    });
    expect(pathsFor([staged], "unstaged")).toEqual(["new/a"]);
    expect(pathsFor([staged], "staged")).toEqual(["new/a", "old/a"]);
  });
});
