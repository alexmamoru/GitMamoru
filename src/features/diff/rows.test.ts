import { describe, expect, it } from "vitest";

import type { DiffLine } from "../../types/generated/DiffLine";
import type { FileDiff } from "../../types/generated/FileDiff";
import {
  changeRows,
  hunkRows,
  lineKey,
  partners,
  splitRows,
  unifiedRows,
  widestLine,
} from "./rows";
import { tokenize, wordDiff } from "./wordDiff";

const line = (kind: DiffLine["kind"], text: string): DiffLine => ({ kind, old: null, new: null, text, noNewline: false });

const diff: FileDiff = {
  path: "f",
  oldPath: null,
  binary: false,
  newFile: false,
  deletedFile: false,
  oldMode: null,
  newMode: null,
  tooLarge: false,
  size: 0,
  fingerprint: "x",
  partial: true,
  hunks: [
    {
      oldStart: 5,
      oldLines: 4,
      newStart: 5,
      newLines: 5,
      section: "fn main",
      lines: [
        line("context", "a"),
        line("removed", "b"),
        line("removed", "c"),
        line("added", "B"),
        line("added", "C"),
        line("added", "X"),
        line("context", "d"),
      ],
    },
    { oldStart: 20, oldLines: 1, newStart: 21, newLines: 1, section: "", lines: [line("removed", "y"), line("added", "Y")] },
  ],
};

describe("diff rows", () => {
  it("finds separate change blocks inside a single whole-file hunk", () => {
    const full = {
      ...diff,
      hunks: [{
        ...diff.hunks[0]!,
        lines: [
          line("context", "prefix"),
          line("removed", "before"),
          line("added", "after"),
          line("context", "between"),
          line("added", "insertion"),
          line("context", "unchanged"),
          line("removed", "deletion"),
        ],
      }],
    };
    expect(changeRows(unifiedRows(full))).toEqual([2, 5, 7]);
    expect(changeRows(splitRows(full))).toEqual([2, 4, 6]);
  });

  it("unified: a header per hunk with the hidden gap, then every line", () => {
    const rows = unifiedRows(diff);
    expect(rows).toHaveLength(2 + 7 + 2);
    expect(rows[0]).toEqual({ type: "hunk", hunk: 0, header: "@@ -5,4 +5,5 @@ fn main", gap: 4 });
    expect(rows[8]).toMatchObject({ type: "hunk", hunk: 1, gap: 11 });
    expect(hunkRows(rows)).toEqual([0, 8]);
  });

  it("split: removed lines next to added ones, extra lines alone", () => {
    const rows = splitRows(diff);
    const pairs = rows.flatMap((r) => (r.type === "pair" ? [[r.left?.line.text ?? null, r.right?.line.text ?? null]] : []));
    expect(pairs).toEqual([
      ["a", "a"],
      ["b", "B"],
      ["c", "C"],
      [null, "X"],
      ["d", "d"],
      ["y", "Y"],
    ]);
  });

  it("pairs changed lines for word highlighting", () => {
    const map = partners(diff);
    expect(map.get(lineKey({ hunk: 0, line: 1 }))?.text).toBe("B");
    expect(map.get(lineKey({ hunk: 0, line: 4 }))?.text).toBe("c");
    expect(map.has(lineKey({ hunk: 0, line: 5 }))).toBe(false);
  });
});

describe("word diff", () => {
  it("tokenizes words, spaces and punctuation", () => {
    expect(tokenize("let x = foo(bar);")).toEqual(["let", " ", "x", " ", "=", " ", "foo", "(", "bar", ")", ";"]);
    expect(tokenize("ünï code")).toEqual(["ünï", " ", "code"]);
  });

  it("marks only the changed words", () => {
    const result = wordDiff("const value = 1;", "const total = 1;");
    expect(result).toEqual({ before: [{ start: 6, end: 11 }], after: [{ start: 6, end: 11 }] });
  });

  it("marks insertions on one side only", () => {
    const result = wordDiff("call(a)", "call(a, b)");
    expect(result?.before).toEqual([]);
    expect(result?.after).toEqual([{ start: 6, end: 9 }]);
  });

  it("gives up on unrelated or very long lines", () => {
    expect(wordDiff("alpha beta gamma", "one two three")).toBeNull();
    expect(wordDiff("x ".repeat(500), "y ".repeat(500))).toBeNull();
  });
});

describe("widestLine", () => {
  it("counts the columns of the longest line, tabs to the next stop", () => {
    const line = (text: string) => ({ text }) as DiffLine;
    const diff = {
      hunks: [{ lines: [line("abc"), line("\tx"), line("ab\tcd")] }],
    } as unknown as FileDiff;
    // "\tx" is 9 columns; "ab\tcd" is 10.
    expect(widestLine(diff)).toBe(10);
  });
});
