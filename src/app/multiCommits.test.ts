import { describe, expect, it } from "vitest";

import type { GraphRow } from "../types/generated/GraphRow";
import type { PlanCommit } from "../types/generated/PlanCommit";
import {
  dropSteps,
  isUnbroken,
  moveSteps,
  squashMessage,
  squashSteps,
} from "./multiCommits";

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

  it("moves a commit past its newer or older neighbour", () => {
    // Plans are oldest first: the commit is first when moving up, second
    // when moving down (the rebase starts one commit lower).
    const order = (steps: { oid: string }[]) => steps.map((s) => s.oid);
    expect(
      order(moveSteps([commit("a"), commit("b"), commit("c")], "a", "up")),
    ).toEqual(["b", "a", "c"]);
    expect(
      order(moveSteps([commit("a"), commit("b"), commit("c")], "b", "down")),
    ).toEqual(["b", "a", "c"]);
    expect(() => moveSteps([commit("a")], "a", "up")).toThrow();
  });

  it("gives squashed commits the oldest title and all titles below", () => {
    const named = (oid: string, subject: string) =>
      ({ ...commit(oid), subject });
    const plan = [named("a", "A"), named("b", "B"), named("c", "C")];
    expect(squashMessage(plan)).toBe("A\n\nA\nB\nC");
    const steps = squashSteps(plan, new Set(["a", "c"]));
    expect(steps.map((s) => s.message)).toEqual([null, null, "A\n\nA\nC"]);
  });
});
