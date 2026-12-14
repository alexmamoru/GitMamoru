/**
 * Drawing of the commit graph on a canvas. Pure functions of the row data:
 * the layout itself comes from the backend (`git::graph`).
 */
import type { GraphRow } from "../../types/generated/GraphRow";

/** Lane colours, chosen to stay apart from each other in both themes. */
export const LANE_COLORS = {
  dark: ["#5b9bff", "#f5a524", "#3fcf8e", "#e5649b", "#a77bf3", "#22c3d6", "#f2706b", "#c3d64b", "#ff8f3f", "#8f9bff", "#2fb59a", "#d97ee8"],
  light: ["#2563eb", "#b86a09", "#15935c", "#c2306f", "#7c3aed", "#0e8fa1", "#d23f3a", "#6f7e0c", "#c95a14", "#4450e0", "#147f6a", "#a442b8"],
} as const;

export const LANE_WIDTH = 14;
const PADDING = 6;

export function laneColor(colors: readonly string[], index: number): string {
  return colors[index % colors.length] ?? "#888888";
}

export function laneX(lane: number): number {
  return PADDING + lane * LANE_WIDTH + LANE_WIDTH / 2;
}

/** Width in pixels needed for `lanes` lanes. */
export function graphWidth(lanes: number): number {
  return PADDING * 2 + Math.max(lanes, 1) * LANE_WIDTH;
}

export interface DrawOptions {
  rowHeight: number;
  colors: readonly string[];
  /** Fill of hollow nodes; the row background. */
  background: string;
  /** Ring around the selected node. */
  ring: string;
  selectedIndex: number | null;
}

/** A vertical S-curve from (x1, y1) to (x2, y2), or a straight line. */
function segment(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.moveTo(x1, y1);
  if (x1 === x2) {
    ctx.lineTo(x2, y2);
  } else {
    const mid = (y1 + y2) / 2;
    ctx.bezierCurveTo(x1, mid, x2, mid, x2, y2);
  }
}

/**
 * Draws `rows` (row `firstIndex` at the top of the canvas). Missing rows,
 * not loaded yet, are left empty.
 */
export function drawGraph(
  ctx: CanvasRenderingContext2D,
  rows: readonly (GraphRow | undefined)[],
  firstIndex: number,
  options: DrawOptions,
) {
  const { rowHeight: h, colors } = options;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";

  rows.forEach((row, k) => {
    if (!row) return;
    const top = k * h;
    const mid = top + h / 2;
    const bottom = top + h;
    ctx.setLineDash(row.kind === "workingTree" ? [3, 3] : []);
    for (const edge of row.edges) {
      ctx.strokeStyle = laneColor(colors, edge.color);
      ctx.beginPath();
      if (edge.kind === "through") segment(ctx, laneX(edge.from), top, laneX(edge.to), bottom);
      else if (edge.kind === "in") segment(ctx, laneX(edge.from), top, laneX(edge.to), mid);
      else segment(ctx, laneX(edge.from), mid, laneX(edge.to), bottom);
      ctx.stroke();
    }
  });
  ctx.setLineDash([]);

  // Nodes on top of the lines.
  const radius = Math.max(3, Math.round(h * 0.2));
  rows.forEach((row, k) => {
    if (!row) return;
    const x = laneX(row.lane);
    const y = k * h + h / 2;
    const color = laneColor(colors, row.color);
    ctx.globalAlpha = row.matched === false ? 0.3 : 1;
    ctx.beginPath();
    if (row.kind === "workingTree") {
      ctx.setLineDash([2, 2]);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = options.background;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (row.parents.length > 1) {
      // Merge commits get a smaller, hollow node.
      ctx.arc(x, y, radius - 1, 0, Math.PI * 2);
      ctx.fillStyle = options.background;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.stroke();
    } else {
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    if (firstIndex + k === options.selectedIndex) {
      ctx.beginPath();
      ctx.arc(x, y, radius + 3, 0, Math.PI * 2);
      ctx.strokeStyle = options.ring;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}
