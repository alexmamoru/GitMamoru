import { describe, expect, it } from "vitest";

import type { GraphRow } from "../types/generated/GraphRow";
import {
  MAX_PAGES,
  PAGE_SIZE,
  type GraphView,
  branchLine,
  graphRow,
  isAncestorOf,
  onHeadLine,
  rowsBetween,
  useGraph,
  withPage,
} from "./graph";

const rows = (page: number) => [{ subject: `p${String(page)}` } as GraphRow];

describe("graph page cache", () => {
  it("finds rows through their page", () => {
    const pages = withPage(new Map(), 2, [{ subject: "x" } as GraphRow]);
    const view = { pages } as unknown as GraphView;
    expect(graphRow(view, 2 * PAGE_SIZE)?.subject).toBe("x");
    expect(graphRow(view, 0)).toBeUndefined();
  });

  it("keeps at most MAX_PAGES, dropping the pages farthest from the new one", () => {
    let pages = new Map<number, readonly GraphRow[]>();
    for (let page = 0; page < MAX_PAGES; page++)
      pages = withPage(pages, page, rows(page));
    pages = withPage(pages, MAX_PAGES, rows(MAX_PAGES));
    expect(pages.size).toBe(MAX_PAGES);
    expect(pages.has(0)).toBe(false);
    expect(pages.has(MAX_PAGES)).toBe(true);
  });
});

describe("choosing rows with Ctrl", () => {
  it("moves the selection off a row taken out of the choice", () => {
    const commits = ["a", "b", "c"].map(
      (oid) => ({ kind: "commit", oid }) as GraphRow,
    );
    const view = {
      pages: new Map([[0, commits]]),
      selected: { key: "a", index: 0 },
      multi: [],
    } as unknown as GraphView;
    useGraph.setState({ graphs: { "/r": view } });
    const store = useGraph.getState();
    store.toggleSelect("/r", "c", 2);
    store.toggleSelect("/r", "b", 1);
    expect(useGraph.getState().graphs["/r"]?.multi).toEqual(["a", "b", "c"]);
    // Taking "b" out: the nearest remaining row becomes the selected one.
    store.toggleSelect("/r", "b", 1);
    const after = useGraph.getState().graphs["/r"];
    expect(after?.multi).toEqual(["a", "c"]);
    expect(after?.selected?.key).not.toBe("b");
    // Down to one row: a single selection of the row left.
    store.toggleSelect("/r", after?.selected?.key ?? "", 0);
    const single = useGraph.getState().graphs["/r"];
    expect(single?.multi).toEqual([]);
    expect(single?.selected?.key).toBe(
      after?.selected?.key === "a" ? "c" : "a",
    );
  });
});

describe("choosing rows with Shift", () => {
  it("takes the line of the newer row, not other branches in between", () => {
    // a - b - c - d on one line; x and y (another branch) sit in between.
    const row = (oid: string, parents: string[]) =>
      ({ kind: "commit", oid, parents }) as unknown as GraphRow;
    const view = {
      pages: new Map([
        [
          0,
          [
            row("a", ["b"]),
            row("x", ["y"]),
            row("b", ["c"]),
            row("y", ["c"]),
            row("c", ["d"]),
            row("d", []),
          ],
        ],
      ]),
    } as unknown as GraphView;
    expect(rowsBetween(view, 0, 4)).toEqual(["a", "b", "c"]);
    expect(rowsBetween(view, 4, 0)).toEqual(["a", "b", "c"]);
    // From the other branch: its own line.
    expect(rowsBetween(view, 1, 5)).toEqual(["x", "y", "c", "d"]);
  });
});

describe("branchLine", () => {
  it("follows the tip's first parents while they stay in its lane", () => {
    const row = (oid: string, lane: number, parents: string[]) =>
      ({ kind: "commit", oid, lane, parents }) as unknown as GraphRow;
    // f2 - f1 on lane 1 branch off m1 (lane 0); m2 is on lane 0 too.
    const pages = new Map([
      [
        0,
        [
          row("m2", 0, ["m1"]),
          row("f2", 1, ["f1"]),
          row("f1", 1, ["m1"]),
          row("m1", 0, ["m0"]),
          row("m0", 0, []),
        ],
      ],
    ]);
    expect([...branchLine(pages, "f2")]).toEqual(["f2", "f1"]);
    expect([...branchLine(pages, "m2")]).toEqual(["m2", "m1", "m0"]);
    expect(branchLine(pages, "unknown").size).toBe(0);
  });
});

describe("commit relations", () => {
  const row = (oid: string, parents: string[]) =>
    ({ kind: "commit", oid, parents, lane: 0 }) as unknown as GraphRow;
  // h - g - m(merge of f) - e ; f on a side branch from e; x elsewhere.
  const pages = new Map([
    [
      0,
      [
        row("x", ["e"]),
        row("h", ["g"]),
        row("g", ["m"]),
        row("m", ["e", "f"]),
        row("f", ["e"]),
        row("e", []),
      ],
    ],
  ]);
  it("knows the branch's own commits, up to a merge", () => {
    expect(onHeadLine(pages, "h", "h")).toBe(true);
    expect(onHeadLine(pages, "h", "g")).toBe(true);
    // Below the merge a rebase would refuse.
    expect(onHeadLine(pages, "h", "e")).toBe(false);
    expect(onHeadLine(pages, "h", "x")).toBe(false);
    expect(onHeadLine(pages, null, "h")).toBe(false);
  });
  it("finds ancestors through all parents", () => {
    expect(isAncestorOf(pages, "f", "h")).toBe(true);
    expect(isAncestorOf(pages, "e", "x")).toBe(true);
    expect(isAncestorOf(pages, "x", "h")).toBe(false);
  });
});
