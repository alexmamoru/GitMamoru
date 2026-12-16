import { describe, expect, it } from "vitest";

import type { GraphRow } from "../../types/generated/GraphRow";
import { type CombineTarget, combineItems } from "./combineMenu";

// head (feature) -> mid -> prod -> base; "other" is a separate line on base.
const row = (oid: string, parents: string[]) =>
  ({ kind: "commit", oid, parents }) as unknown as GraphRow;
const pages = new Map([
  [
    0,
    [
      row("head", ["mid"]),
      row("other", ["base"]),
      row("mid", ["prod"]),
      row("prod", ["base"]),
      row("base", []),
    ],
  ],
]);
const target = (oid: string, local: string | null): CombineTarget => ({
  ref: local ? `refs/heads/${local}` : oid,
  label: local ?? oid,
  oid,
  localBranch: local,
});
const labels = (items: ReturnType<typeof combineItems>) =>
  items.map((item) => [item.label, item.onSelect !== undefined]);

describe("fast-forward, merge and rebase menu items", () => {
  it("moves a local branch that is behind the checked-out one, as the reference", () => {
    const items = combineItems("/r", target("prod", "prod"), "feature", "head", pages, false);
    expect(labels(items)).toEqual([
      ["Fast-forward prod to feature", true],
      ["Merge feature into prod", true],
      ["Rebase feature onto prod", false],
    ]);
  });

  it("moves the checked-out branch towards a branch on another line", () => {
    const items = combineItems("/r", target("other", "other"), "feature", "head", pages, false);
    expect(labels(items)).toEqual([
      // Not an ancestor: no fast-forward.
      ["Fast-forward feature to other", false],
      ["Merge other into feature", true],
      ["Rebase feature onto other", true],
    ]);
  });

  it("offers nothing while busy, on the head itself, or with a detached HEAD", () => {
    for (const items of [
      combineItems("/r", target("other", "other"), "feature", "head", pages, true),
      combineItems("/r", target("head", "feature"), "feature", "head", pages, false),
      combineItems("/r", target("other", "other"), null, "head", pages, false),
    ])
      expect(items.every((item) => item.onSelect === undefined)).toBe(true);
  });

  it("lets Git decide when the commits are not loaded", () => {
    const items = combineItems("/r", target("far", "far"), "feature", "head", pages, false);
    expect(items.every((item) => item.onSelect !== undefined)).toBe(true);
  });
});
