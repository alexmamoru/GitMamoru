import { describe, expect, it } from "vitest";

import { lineOf, parseConflicts, resolveBlock } from "./markers";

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
