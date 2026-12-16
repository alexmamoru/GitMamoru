import { describe, expect, it } from "vitest";

import { alignedLine, stretches } from "./align";
import { segments } from "./markers";

// Common 2 lines; a conflict of 4 lines in A and none in B (removed there);
// common 3 lines; a conflict of 1 line in A and 3 in B; common 1 line.
const text = [
  "c1",
  "c2",
  "<<<<<<< HEAD",
  "a1",
  "a2",
  "a3",
  "a4",
  "=======",
  ">>>>>>> other",
  "c3",
  "c4",
  "c5",
  "<<<<<<< HEAD",
  "x",
  "=======",
  "y1",
  "y2",
  "y3",
  ">>>>>>> other",
  "c6",
  "",
].join("\n");
const list = stretches(segments(text), [[], []]);

describe("aligned scrolling", () => {
  it("measures each piece in each pane", () => {
    expect(list.map((s) => [s.a.count, s.b.count])).toEqual([
      [2, 2],
      [4, 0],
      [3, 3],
      [1, 3],
      [1, 1],
    ]);
  });

  it("follows common text line for line", () => {
    expect(alignedLine(list, "a", "b", 1)).toBe(1);
    // c3 is line 6 in A and line 2 in B.
    expect(alignedLine(list, "a", "b", 6)).toBe(2);
    expect(alignedLine(list, "b", "a", 2)).toBe(6);
  });

  it("waits at a removed part while the other side scrolls through it", () => {
    expect(alignedLine(list, "a", "b", 2)).toBe(2);
    expect(alignedLine(list, "a", "b", 4)).toBe(2);
    expect(alignedLine(list, "a", "b", 5.9)).toBe(2);
  });

  it("moves in proportion inside a conflict of different sizes", () => {
    // y2 (B line 6) is half-way through B's part; A's part is one line (9).
    expect(alignedLine(list, "b", "a", 6.5)).toBeCloseTo(9.5);
  });

  it("goes on below the end", () => {
    // A has 11 lines, B 9.
    expect(alignedLine(list, "a", "b", 20)).toBe(18);
  });
});
