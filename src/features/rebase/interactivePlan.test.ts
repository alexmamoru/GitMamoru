import { describe, expect, it } from "vitest";

import {
  type PlanItem,
  firstKeptError,
  moveItem,
  rewordMessage,
  toSteps,
} from "./interactivePlan";

const item = (oid: string, extra: Partial<PlanItem> = {}): PlanItem => ({
  oid,
  subject: oid.toUpperCase(),
  message: oid.toUpperCase(),
  author: "Test",
  time: 0,
  action: "pick",
  newSummary: oid.toUpperCase(),
  ...extra,
});

describe("interactive rebase plan", () => {
  it("moves rows and clamps to the list", () => {
    const list = [item("c"), item("b"), item("a")];
    expect(moveItem(list, "a", 0).map((i) => i.oid)).toEqual(["a", "c", "b"]);
    expect(moveItem(list, "c", 9).map((i) => i.oid)).toEqual(["b", "a", "c"]);
    expect(moveItem(list, "b", 1)).toBe(list);
  });

  it("sends steps oldest first, with the reworded message", () => {
    const list = [
      item("b", { action: "squash" }),
      item("a", {
        action: "reword",
        message: "A\n\nbody",
        newSummary: " New A ",
      }),
    ];
    expect(toSteps(list)).toEqual([
      { oid: "a", action: "reword", message: "New A\n\nbody" },
      { oid: "b", action: "squash", message: null },
    ]);
    expect(rewordMessage(item("x", { newSummary: "Only" }))).toBe("Only");
  });

  it("refuses a squash with nothing kept below it and an empty message", () => {
    expect(firstKeptError([item("b"), item("a", { action: "fixup" })])).toBe(
      "squashFirst",
    );
    expect(
      firstKeptError([
        item("b", { action: "squash" }),
        item("a", { action: "drop" }),
      ]),
    ).toBe("squashFirst");
    expect(
      firstKeptError([item("a", { action: "reword", newSummary: " " })]),
    ).toBe("emptyMessage");
    expect(firstKeptError([item("b", { action: "squash" }), item("a")])).toBe(
      null,
    );
  });
});
