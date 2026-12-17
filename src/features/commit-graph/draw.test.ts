import { describe, expect, it } from "vitest";

import type { GraphRow } from "../../types/generated/GraphRow";
import {
  type DrawOptions,
  LANE_COLORS,
  dashedEdge,
  drawGraph,
  graphWidth,
  laneColor,
  laneWidthFor,
  laneX,
  nodeX,
} from "./draw";

/** Records the calls a canvas receives. */
function recorder() {
  const calls: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_target, name: string) =>
        (...args: unknown[]) => {
          calls.push(
            `${name}(${args.map((a) => (typeof a === "number" ? Math.round(a) : JSON.stringify(a))).join(",")})`,
          );
          // Gradients are objects with their own methods.
          return { addColorStop: () => undefined };
        },
      set: (_target, name: string, value: unknown) => {
        calls.push(`${name}=${String(value)}`);
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const row = (change: Partial<GraphRow>): GraphRow => ({
  kind: "commit",
  oid: "a",
  parents: ["b"],
  authorName: "Ann Lee",
  authorEmail: "ann@example.org",
  authorTime: 0,
  committerName: "",
  committerTime: 0,
  subject: "",
  lane: 0,
  color: 0,
  edges: [],
  matched: null,
  lineRef: null,
  ...change,
});

const options: DrawOptions = {
  style: "full",
  rowHeight: 20,
  laneWidth: 16,
  colors: LANE_COLORS.dark,
  background: "#000",
  shade: { color: "0, 0, 0", strength: 0.75 },
  ring: "#fff",
  selectedIndex: null,
  avatars: "initials",
  pixelRatio: 1,
  width: 200,
  gutter: 20,
  headIndex: null,
  wipColor: null,
  headColor: null,
  conflict: false,
  labelled: new Set<string>(),
};

describe("graph geometry", () => {
  it("places lanes at fixed steps", () => {
    expect(laneX(1, 16) - laneX(0, 16)).toBe(16);
    expect(graphWidth(3, 16)).toBeGreaterThan(3 * 16);
    expect(laneWidthFor(30, "full")).toBeGreaterThanOrEqual(22);
    expect(laneWidthFor(30, "compact")).toBe(14);
    expect(laneColor(["a", "b"], 3)).toBe("b");
  });

  it("draws straight lines within a lane and rounded corners between lanes", () => {
    const { ctx, calls } = recorder();
    const edges = [
      { from: 0, to: 0, color: 0, kind: "out" as const, dashed: false },
      { from: 0, to: 1, color: 1, kind: "out" as const, dashed: false },
    ];
    drawGraph(ctx, [row({ edges })], 0, options);
    expect(calls.filter((c) => c.startsWith("arcTo"))).toHaveLength(1);
    // The merge line leaves the node horizontally (y = 10) before turning down.
    const x0 = Math.round(laneX(0, 16));
    const x1 = Math.round(laneX(1, 16));
    expect(calls).toContain(`moveTo(${String(x0)},10)`);
    expect(calls).toContain(`lineTo(${String(x1)},20)`);
  });

  it("shows initials, dims unmatched rows and skips missing rows; no ring on the selection", () => {
    const { ctx, calls } = recorder();
    drawGraph(ctx, [undefined, row({ matched: false })], 10, {
      ...options,
      selectedIndex: 11,
    });
    expect(calls).toContain(
      'fillText("AL",8,31)'.replace("8", String(Math.round(laneX(0, 16)))),
    );
    expect(calls).toContain("globalAlpha=0.3");
    // Avatar clip and avatar ring on the second row (y = 30); the selection has no ring.
    const arcs = calls.filter((c) => c.startsWith("arc("));
    // The faded one: the solid disc under it, its clip and its ring.
    expect(arcs).toHaveLength(3);
    for (const arc of arcs) expect(arc).toMatch(/^arc\(\d+,30,/);
  });

  it("shades the right of the column and ends rows with a lane-coloured marker", () => {
    const { ctx, calls } = recorder();
    drawGraph(
      ctx,
      [
        row({
          edges: [{ from: 0, to: 0, color: 0, kind: "through", dashed: false }],
        }),
      ],
      0,
      options,
    );
    // Band up to the marker, shade over the gutter, marker in the last 3 pixels, drawn last.
    // Unselected bands are thinner than the row (80 % of 20 px, centred).
    expect(calls).toContain(
      `fillRect(${String(Math.round(laneX(0, 16)))},2,${String(197 - Math.round(laneX(0, 16)))},16)`,
    );
    expect(calls).toContain("createLinearGradient(180,0,197,0)");
    expect(calls).toContain("fillRect(180,0,17,20)");
    const marker = calls.lastIndexOf("fillRect(197,1,3,18)");
    expect(marker).toBeGreaterThan(calls.indexOf("fillRect(180,0,17,20)"));
  });

  it("highlights the selected row with a stronger band of the same height", () => {
    const { ctx, calls } = recorder();
    drawGraph(ctx, [row({}), row({})], 0, { ...options, selectedIndex: 1 });
    expect(calls).toContain("globalAlpha=0.45");
    const x0 = Math.round(laneX(0, 16));
    expect(calls).toContain(
      `fillRect(${String(x0)},22,${String(197 - x0)},16)`,
    );
    expect(calls).toContain(`fillRect(${String(x0)},2,${String(197 - x0)},16)`);
  });

  it("draws merge commits as small dots", () => {
    const { ctx, calls } = recorder();
    drawGraph(ctx, [row({ parents: ["b", "c"] })], 0, options);
    expect(calls.filter((c) => c.startsWith("arc("))).toHaveLength(1);
    expect(calls.some((c) => c.startsWith("fillText"))).toBe(false);
  });

  it("keeps commits of cut-off lanes at the column edge and shades the edge", () => {
    const { ctx, calls } = recorder();
    const narrow = { ...options, width: 80 };
    drawGraph(ctx, [row({ lane: 9 })], 0, narrow);
    const radius = Math.max(5, Math.round(20 * 0.36));
    const x = Math.round(nodeX(9, 16, 60, radius));
    expect(x).toBeLessThan(60);
    expect(calls.find((c) => c.startsWith("arc("))).toMatch(
      new RegExp(`^arc\\(${String(x)},10,`),
    );
    expect(calls.some((c) => c.startsWith("createLinearGradient"))).toBe(true);

    // Without a gutter (compact style) the shadow appears only when lanes are cut.
    const { ctx: wide, calls: wideCalls } = recorder();
    drawGraph(wide, [row({ lane: 0 })], 0, {
      ...options,
      style: "compact",
      gutter: 0,
    });
    expect(wideCalls.some((c) => c.startsWith("createLinearGradient"))).toBe(
      false,
    );
  });

  it("compact style: S-curves, plain dots, no bands", () => {
    const { ctx, calls } = recorder();
    const edges = [
      { from: 0, to: 1, color: 1, kind: "out" as const, dashed: false },
    ];
    drawGraph(ctx, [row({ edges })], 0, { ...options, style: "compact" });
    expect(calls.filter((c) => c.startsWith("bezierCurveTo"))).toHaveLength(1);
    expect(
      calls.filter(
        (c) =>
          c.startsWith("fillRect") ||
          c.startsWith("fillText") ||
          c.startsWith("arcTo"),
      ),
    ).toEqual([]);
    expect(calls.filter((c) => c.startsWith("arc("))).toHaveLength(1);
  });
});

describe("faded commits", () => {
  it("stand on a solid disc, so lines do not show through", () => {
    const { ctx, calls } = recorder();
    drawGraph(ctx, [row({ matched: false })], 0, options);
    const faded = calls.indexOf("globalAlpha=0.35");
    expect(faded).toBeGreaterThan(0);
    expect(calls.slice(faded - 4, faded)).toEqual([
      expect.stringMatching(/^beginPath/),
      expect.stringMatching(/^arc/),
      `fillStyle=${options.background}`,
      expect.stringMatching(/^fill\(/),
    ]);
  });
});

describe("dashedEdge", () => {
  const link = { ...options, headIndex: 3, wipColor: 0 };
  const through = {
    from: 0,
    to: 0,
    color: 0,
    kind: "through",
    dashed: false,
  } as const;
  const commit = row({});
  it("dashes the line from uncommitted changes down to HEAD only", () => {
    expect(
      dashedEdge(
        0,
        row({ kind: "workingTree" }),
        { ...through, kind: "out" },
        link,
      ),
    ).toBe(true);
    expect(dashedEdge(2, commit, through, link)).toBe(true);
    expect(dashedEdge(2, commit, { ...through, color: 1 }, link)).toBe(false);
    expect(dashedEdge(3, commit, { ...through, kind: "in" }, link)).toBe(true);
    expect(dashedEdge(3, commit, { ...through, kind: "out" }, link)).toBe(
      false,
    );
    expect(dashedEdge(5, commit, through, link)).toBe(false);
    // A merge above HEAD whose other parent is HEAD joins its lane: solid.
    expect(
      dashedEdge(1, commit, { ...through, from: 1, kind: "out" }, link),
    ).toBe(false);
    expect(dashedEdge(2, commit, through, { ...link, headIndex: null })).toBe(
      false,
    );
  });

  it("ends the dotted line where a merge joins it above HEAD", () => {
    const joined = { ...link, headIndex: 4, wipEnd: 1 };
    expect(dashedEdge(0, commit, through, joined)).toBe(true);
    // At the merge's row the line passes dotted, below it is solid.
    expect(dashedEdge(1, commit, through, joined)).toBe(true);
    expect(dashedEdge(2, commit, through, joined)).toBe(false);
    expect(dashedEdge(4, commit, { ...through, kind: "in" }, joined)).toBe(
      false,
    );
  });

  it("keeps other lanes solid through another worktree's row", () => {
    const worktree = row({ kind: "worktree" });
    expect(dashedEdge(6, worktree, { ...through, color: 4 }, link)).toBe(false);
    expect(
      dashedEdge(6, worktree, { ...through, color: 4, dashed: true }, link),
    ).toBe(true);
  });
});
