import { describe, expect, it } from "vitest";

import type { Blame } from "../../types/generated/Blame";
import type { DiffLine } from "../../types/generated/DiffLine";
import type { FileDiff } from "../../types/generated/FileDiff";
import { authorTint, canAnnotate, commitOf, shortAuthor } from "./annotations";

const blame = (oids: string[]): Blame => ({
  commits: oids.map((oid) => ({
    oid,
    author: "Ann Lee",
    email: "ann@example.com",
    time: 0,
    summary: "",
    path: "f",
    previous: null,
  })),
  lines: oids.map((_, commit) => ({ commit, original: 1, text: "" })),
});

const line = (
  kind: DiffLine["kind"],
  old: number | null,
  now: number | null,
): DiffLine => ({ kind, old, new: now, text: "", noNewline: false });

const diff = (change: Partial<FileDiff>): FileDiff => ({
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
      oldStart: 1,
      oldLines: 1,
      newStart: 1,
      newLines: 1,
      section: "",
      lines: [line("context", 1, 1)],
    },
  ],
  ...change,
});

describe("annotations", () => {
  const sides = { before: blame(["a", "b"]), after: blame(["c", "000"]) };

  it("takes removed lines from the older version, others from the newer", () => {
    expect(commitOf(sides, line("removed", 2, null))?.oid).toBe("b");
    expect(commitOf(sides, line("context", 2, 1))?.oid).toBe("c");
    expect(commitOf(sides, line("added", null, 1))?.oid).toBe("c");
  });

  it("tells lines not committed yet from unknown ones", () => {
    expect(commitOf(sides, line("added", null, 2))).toBeNull();
    expect(commitOf(sides, line("added", null, 9))).toBeUndefined();
    expect(
      commitOf({ ...sides, before: null }, line("removed", 1, null)),
    ).toBeUndefined();
  });

  it("is offered only where lines have authors", () => {
    const unstaged = { kind: "unstaged" } as const;
    const commit = { kind: "commit", oid: "a" } as const;
    expect(canAnnotate(diff({}), unstaged)).toBe(true);
    expect(canAnnotate(diff({ newFile: true }), unstaged)).toBe(false);
    expect(canAnnotate(diff({ newFile: true }), commit)).toBe(true);
    expect(canAnnotate(diff({ binary: true }), commit)).toBe(false);
    expect(canAnnotate(diff({ hunks: [] }), commit)).toBe(false);
  });

  it("shortens the name and gives an author one colour", () => {
    expect(shortAuthor(" Ann  Lee ")).toBe("Lee");
    expect(shortAuthor("root")).toBe("root");
    const [a, b] = blame(["a", "b"]).commits;
    if (!a || !b) throw new Error("no commits");
    expect(authorTint(a)).toBe(authorTint({ ...b, email: "ANN@example.com" }));
  });
});
