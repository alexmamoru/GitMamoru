import { describe, expect, it } from "vitest";

import type { GraphRow } from "../types/generated/GraphRow";
import type { PlanCommit } from "../types/generated/PlanCommit";
import { dropSteps, isUnbroken, squashSteps } from "./multiCommits";

const row = (oid: string, parents: string[]) =>
  ({ oid, parents }) as unknown as GraphRow;
const commit = (oid: string): PlanCommit => ({
  oid,
  subject: oid,
  message: oid,
  author: "a",
  time: 0,
});

describe("several commits", () => {
  it("knows an unbroken line from a broken one", () => {
    expect(isUnbroken([row("c", ["b"]), row("b", ["a"])])).toBe(true);
    expect(isUnbroken([row("c", ["b"]), row("a", ["z"])])).toBe(false);
    expect(isUnbroken([row("m", ["b", "x"]), row("b", ["a"])])).toBe(false);
  });

  it("squashes into the oldest chosen commit and drops what is asked", () => {
    const plan = [commit("a"), commit("b"), commit("c"), commit("d")];
    expect(squashSteps(plan, new Set(["b", "c"])).map((s) => s.action)).toEqual(
      ["pick", "pick", "squash", "pick"],
    );
    expect(dropSteps(plan, new Set(["a", "d"])).map((s) => s.action)).toEqual([
      "drop",
      "pick",
      "pick",
      "drop",
    ]);
  });
});
