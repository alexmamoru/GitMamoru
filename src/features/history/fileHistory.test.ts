import { describe, expect, it } from "vitest";

import type { FileCommit } from "../../types/generated/FileCommit";
import { versionsTarget } from "./fileHistory";

const commit = (oid: string, extra: Partial<FileCommit> = {}): FileCommit => ({
  oid,
  parents: [`${oid}p`],
  author: "A",
  email: "a@b",
  time: 0,
  subject: oid,
  path: "new.txt",
  oldPath: null,
  status: "M",
  ...extra,
});

describe("file history versions", () => {
  const list = [
    commit("c3"),
    commit("c2", { status: "R", oldPath: "old.txt" }),
    commit("c1", { path: "old.txt", parents: [], status: "A" }),
  ];

  it("a commit against its parent, with the name in the parent", () => {
    expect(versionsTarget(list, list[1]!, null)).toEqual({
      file: "new.txt",
      source: { kind: "versions", from: "c2p", to: "c2", fromPath: "old.txt" },
      siblings: [],
    });
    expect(versionsTarget(list, list[2]!, null).source).toEqual({
      kind: "versions",
      from: null,
      to: "c1",
      fromPath: "old.txt",
    });
  });

  it("two commits: older to newer, whichever was chosen first", () => {
    const expected = {
      file: "new.txt",
      source: { kind: "versions", from: "c1", to: "c3", fromPath: "old.txt" },
      siblings: [],
    };
    expect(versionsTarget(list, list[0]!, list[2]!)).toEqual(expected);
    expect(versionsTarget(list, list[2]!, list[0]!)).toEqual(expected);
  });
});
