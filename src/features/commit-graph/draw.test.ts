import { describe, expect, it } from "vitest";

import type { GraphRow } from "../../types/generated/GraphRow";
import { LANE_COLORS, drawGraph, graphWidth, laneColor, laneX } from "./draw";

/** Records the calls a canvas receives. */
function recorder() {
  const calls: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_target, name: string) => (...args: unknown[]) => {
        calls.push(`${name}(${args.map((a) => (typeof a === "number" ? Math.round(a) : JSON.stringify(a))).join(",")})`);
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
  authorName: "",
  authorEmail: "",
  authorTime: 0,
  committerName: "",
  committerTime: 0,
  subject: "",
  lane: 0,
  color: 0,
  edges: [],
  matched: null,
  ...change,
});

const options = { rowHeight: 20, colors: LANE_COLORS.dark, background: "#000", ring: "#fff", selectedIndex: null };

describe("graph geometry", () => {
  it("places lanes at fixed steps", () => {
    expect(laneX(1) - laneX(0)).toBe(14);
    expect(graphWidth(3)).toBeGreaterThan(3 * 14);
    expect(laneColor(["a", "b"], 3)).toBe("b");
  });

  it("draws straight lines within a lane and curves between lanes", () => {
    const { ctx, calls } = recorder();
    drawGraph(
      ctx,
      [
        row({
          edges: [
            { from: 0, to: 0, color: 0, kind: "out" },
            { from: 0, to: 1, color: 1, kind: "out" },
          ],
        }),
      ],
      0,
      options,
    );
    expect(calls.filter((c) => c.startsWith("lineTo"))).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith("bezierCurveTo"))).toHaveLength(1);
    // Edges start at the node centre (y = 10) and end at the row bottom (y = 20).
    expect(calls).toContain(`moveTo(${String(Math.round(laneX(0)))},10)`);
    expect(calls).toContain(`lineTo(${String(Math.round(laneX(0)))},20)`);
  });

  it("dims unmatched commits, skips missing rows and rings the selection", () => {
    const { ctx, calls } = recorder();
    drawGraph(ctx, [undefined, row({ matched: false })], 10, { ...options, selectedIndex: 11 });
    expect(calls).toContain("globalAlpha=0.3");
    expect(calls.filter((c) => c.startsWith("arc("))).toHaveLength(2);
    // The second row is the first drawn: its node is at y = 30.
    expect(calls.find((c) => c.startsWith("arc("))).toMatch(/^arc\(\d+,30,/);
  });
});
