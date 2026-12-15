import { describe, expect, it } from "vitest";

import {
  lineMap,
  replaceRegion,
  togglePick,
  composeResult,
  conflictLines,
  lineOf,
  parseConflicts,
  resolveBlock,
  segments,
  sideText,
} from "./markers";

const merged = [
  "keep\n",
  "<<<<<<< HEAD\n",
  "mine\n",
  "=======\n",
  "theirs\n",
  ">>>>>>> topic\n",
  "middle\n",
  "<<<<<<< HEAD\n",
  "a\n",
  "||||||| base\n",
  "o\n",
  "=======\n",
  "b\n",
  ">>>>>>> topic\n",
  "end\n",
].join("");

describe("conflict markers", () => {
  it("finds blocks with and without base", () => {
    const blocks = parseConflicts(merged);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({
      ours: "mine\n",
      theirs: "theirs\n",
      base: null,
      oursLabel: "HEAD",
      theirsLabel: "topic",
    });
    expect(blocks[1]).toMatchObject({
      ours: "a\n",
      base: "o\n",
      theirs: "b\n",
    });
    expect(lineOf(merged, blocks[1]?.start ?? 0)).toBe(7);
  });

  it("resolves a block with each choice", () => {
    const first = parseConflicts(merged)[0];
    if (!first) throw new Error("no block");
    expect(
      resolveBlock(merged, first, "ours").startsWith("keep\nmine\nmiddle\n"),
    ).toBe(true);
    expect(
      resolveBlock(merged, first, "theirs").startsWith(
        "keep\ntheirs\nmiddle\n",
      ),
    ).toBe(true);
    expect(
      resolveBlock(merged, first, "both").startsWith(
        "keep\nmine\ntheirs\nmiddle\n",
      ),
    ).toBe(true);
    expect(
      resolveBlock(merged, first, "bothTheirsFirst").startsWith(
        "keep\ntheirs\nmine\nmiddle\n",
      ),
    ).toBe(true);
    const once = resolveBlock(merged, first, "ours");
    expect(parseConflicts(once)).toHaveLength(1);
  });

  it("ignores unclosed or broken blocks", () => {
    expect(parseConflicts("<<<<<<< a\nx\n=======\ny\n")).toEqual([]);
    expect(parseConflicts("text with ======= inside\n")).toEqual([]);
  });

  it("handles a last line without a newline", () => {
    const blocks = parseConflicts("<<<<<<< a\nx\n=======\ny\n>>>>>>> b");
    expect(blocks[0]?.theirs).toBe("y\n");
  });
});

describe("composing a result", () => {
  const parts = segments(merged);
  it("splits common text and conflicts", () => {
    expect(parts.map((p) => p.kind)).toEqual([
      "text",
      "conflict",
      "text",
      "conflict",
      "text",
    ]);
    expect(sideText(parts, "ours")).toBe("keep\nmine\nmiddle\na\nend\n");
    expect(sideText(parts, "theirs")).toBe("keep\ntheirs\nmiddle\nb\nend\n");
  });

  it("uses the chosen sides and keeps markers where nothing is chosen", () => {
    const result = composeResult(parts, [["ours", "theirs"], []]);
    expect(
      result.startsWith("keep\nmine\ntheirs\nmiddle\n<<<<<<< HEAD\na\n"),
    ).toBe(true);
    expect(parseConflicts(result)).toHaveLength(1);
    expect(composeResult(parts, [["theirs"], ["ours"]])).toBe(
      "keep\ntheirs\nmiddle\na\nend\n",
    );
    // The order of choice decides the order of the lines.
    expect(
      composeResult(parts, [["theirs", "ours"], ["ours"]]).startsWith(
        "keep\ntheirs\nmine\n",
      ),
    ).toBe(true);
    expect(togglePick(["theirs", "ours"], "theirs")).toEqual(["ours"]);
  });

  it("finds where each conflict starts in a side", () => {
    expect(conflictLines(parts, (b) => b.ours)).toEqual([
      { start: 1, count: 1 },
      { start: 3, count: 1 },
    ]);
  });
});

describe("hand edits", () => {
  it("maps unchanged lines and leaves edited ones out", () => {
    const from = ["a", "b", "c", "d", "e"];
    const to = ["a", "b", "C!", "d", "x", "e"];
    expect(lineMap(from, to)).toEqual([0, 1, null, 3, 5]);
  });

  it("replaces one conflict's region and keeps edits elsewhere", () => {
    const composed = ["top", "mine", "mid", "end"];
    const edited = ["top edited", "mine", "mid", "end"];
    expect(replaceRegion(composed, edited, 1, 1, ["theirs", "mine"])).toEqual([
      "top edited",
      "theirs",
      "mine",
      "mid",
      "end",
    ]);
  });
});
