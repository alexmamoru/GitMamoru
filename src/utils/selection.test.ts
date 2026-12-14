import { describe, expect, it } from "vitest";

import { EMPTY_SELECTION, clickSelection } from "./selection";

const order = ["a", "b", "c", "d", "e"];
const plain = { ctrl: false, shift: false };
const ctrl = { ctrl: true, shift: false };
const shift = { ctrl: false, shift: true };
const list = (s: { paths: ReadonlySet<string> }) => [...s.paths].sort();

describe("clickSelection", () => {
  it("selects one row with a plain click", () => {
    const s = clickSelection(EMPTY_SELECTION, "b", order, plain);
    expect(list(s)).toEqual(["b"]);
    expect(s.anchor).toBe("b");
  });

  it("toggles rows with Ctrl", () => {
    let s = clickSelection(EMPTY_SELECTION, "b", order, plain);
    s = clickSelection(s, "d", order, ctrl);
    expect(list(s)).toEqual(["b", "d"]);
    s = clickSelection(s, "b", order, ctrl);
    expect(list(s)).toEqual(["d"]);
  });

  it("selects a range with Shift from the anchor, in both directions", () => {
    let s = clickSelection(EMPTY_SELECTION, "b", order, plain);
    s = clickSelection(s, "d", order, shift);
    expect(list(s)).toEqual(["b", "c", "d"]);
    s = clickSelection(s, "a", order, shift);
    expect(list(s)).toEqual(["a", "b"]);
  });

  it("adds a range with Ctrl+Shift", () => {
    let s = clickSelection(EMPTY_SELECTION, "a", order, plain);
    s = clickSelection(s, "d", order, ctrl);
    s = clickSelection(s, "e", order, { ctrl: true, shift: true });
    expect(list(s)).toEqual(["a", "d", "e"]);
  });
});
