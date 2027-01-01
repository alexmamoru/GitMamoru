import { describe, expect, it } from "vitest";

import {
  fromWindows,
  lineMap,
  replaceRegion,
  togglePick,
  toggleLine,
  withBase,
  lineTaken,
  composeResult,
  conflictResult,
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

describe("the ancestor of unresolved conflicts", () => {
  const merged = "a\n<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> topic\nz\n";
  const diff3 =
    "a\n<<<<<<< ours\nmine\n||||||| base\nold\n=======\ntheirs\n>>>>>>> theirs\nz\n";

  it("is shown in place of the markers, and the markers are what is saved", () => {
    const parts = withBase(segments(merged), diff3);
    expect(composeResult(parts, [[]], "base")).toBe("a\nold\nz\n");
    // Saved as Git wrote it: no ancestor section added to the markers.
    expect(composeResult(parts, [[]], "markers")).toBe(merged);
    expect(composeResult(parts, [["theirs"]], "base")).toBe("a\ntheirs\nz\n");
  });

  it("is left out when the second merge does not match", () => {
    const parts = withBase(segments(merged), diff3.replace("mine", "other"));
    expect(composeResult(parts, [[]], "base")).toBe(merged);
    expect(withBase(segments(merged), null)).toEqual(segments(merged));
  });
});

describe("single lines", () => {
  const block = parseConflicts(
    "<<<<<<< HEAD\na1\na2\na3\n=======\nb1\nb2\n>>>>>>> feature\n",
  )[0]!;

  it("takes lines one by one, in the order chosen", () => {
    let pick = toggleLine([], block, "theirs", 1);
    pick = toggleLine(pick, block, "ours", 0);
    expect(conflictResult(block, pick)).toBe("b2\na1\n");
    expect(lineTaken(pick, "ours", 0)).toBe(true);
    expect(lineTaken(pick, "ours", 1)).toBe(false);
    // Clicking a taken line again removes it.
    expect(conflictResult(block, toggleLine(pick, block, "ours", 0))).toBe(
      "b2\n",
    );
  });

  it("removes one line from a whole side, keeping the others in place", () => {
    const pick = toggleLine(["theirs", "ours"], block, "ours", 1);
    expect(conflictResult(block, pick)).toBe("b1\nb2\na1\na3\n");
    expect(lineTaken(pick, "ours", 1)).toBe(false);
  });

  it("taking a whole side replaces its single lines", () => {
    const pick = togglePick([{ side: "ours", line: 2 }], "ours");
    expect(pick).toEqual(["ours"]);
    expect(conflictResult(block, pick)).toBe("a1\na2\na3\n");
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

describe("files with Windows line endings", () => {
  const windows = merged.replaceAll("\n", "\r\n");

  it("have the same conflicts", () => {
    expect(parseConflicts(windows)).toHaveLength(parseConflicts(merged).length);
    expect(parseConflicts(windows)[0]?.theirsLabel).toBe("topic");
  });

  it("are told from those with other or mixed endings", () => {
    expect(fromWindows(windows)).toBe(merged);
    for (const text of [merged, "", "one line", "a\r\nb\n", "\na\r\n"])
      expect(fromWindows(text)).toBeNull();
  });
});

describe("lines of the file that look like markers", () => {
  const text = (ours: string, theirs: string, after = "end\n") =>
    `start\n<<<<<<< HEAD\n${ours}=======\n${theirs}>>>>>>> x\n${after}`;

  it("keeps a heading underlined with seven signs whole", () => {
    const ours = "Install\n=======\nrun a\n";
    const theirs = "Install\nrun b\n";
    const versions = { ours: `start\n${ours}end\n`, theirs: `start\n${theirs}end\n` };
    const parts = segments(text(ours, theirs), versions);
    expect(sideText(parts, "ours")).toBe(versions.ours);
    expect(sideText(parts, "theirs")).toBe(versions.theirs);
    expect(composeResult(parts, [[]])).toBe(text(ours, theirs));
    // The other way round, where the first line of signs is Git's.
    const back = { ours: versions.theirs, theirs: versions.ours };
    const swapped = segments(text(theirs, ours), back);
    expect(sideText(swapped, "theirs")).toBe(versions.ours);
  });

  it("adds no newline to a version that ends without one", () => {
    const merged = text("a\n", "b\n", "");
    const parts = segments(merged, { ours: "start\na", theirs: "start\nb\n" });
    expect(composeResult(parts, [["ours"]])).toBe("start\na");
    expect(composeResult(parts, [["ours", "theirs"]])).toBe("start\na\nb\n");
    expect(composeResult(parts, [[]])).toBe(merged);
  });
});
