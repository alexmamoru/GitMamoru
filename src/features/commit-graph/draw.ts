/**
 * Drawing of the commit graph on a canvas. Pure functions of the row data:
 * the layout itself comes from the backend (`git::graph`).
 *
 * Two styles:
 * - full: a line changing lanes runs horizontally at the height of its commit
 *   and turns into the other lane with a rounded corner; commits show the
 *   author's picture in a ring of their lane colour, merge commits a small
 *   dot; rows get a faint band in their lane colour and labels a line to
 *   their commit.
 * - compact: narrow lanes, S-shaped lane changes and plain dots.
 */
import type { GraphRow } from "../../types/generated/GraphRow";
import type { AvatarStyle, GraphStyle } from "../../stores/settingsModel";
import { identiconImage, initials } from "./avatar";

/** Lane colours, chosen to stay apart from each other in both themes. */
export const LANE_COLORS = {
  dark: ["#22a7f0", "#9b4dca", "#e83e8c", "#f0662c", "#f5c842", "#3fcf8e", "#2f7be5", "#d63a3a", "#16b9a6", "#c26bdb", "#8bc34a", "#ff9f43"],
  light: ["#0b7fc0", "#7a2fab", "#c2216c", "#c94a12", "#b88a00", "#15935c", "#1d5fc4", "#b52828", "#0f8a7c", "#9a3fb8", "#5d8f22", "#c96f12"],
} as const;


const PADDING = 6;

export function laneColor(colors: readonly string[], index: number): string {
  return colors[index % colors.length] ?? "#888888";
}

/** Distance between lanes: wide enough for the avatar in the full style. */
export function laneWidthFor(rowHeight: number, style: GraphStyle): number {
  return style === "full" ? Math.round(rowHeight * 0.78) : 14;
}

export function laneX(lane: number, laneWidth: number): number {
  return PADDING + lane * laneWidth + laneWidth / 2;
}

/** Width in pixels needed for `lanes` lanes. */
export function graphWidth(lanes: number, laneWidth: number): number {
  return PADDING * 2 + Math.max(lanes, 1) * laneWidth;
}

export interface DrawOptions {
  style: GraphStyle;
  rowHeight: number;
  laneWidth: number;
  colors: readonly string[];
  /** Fill behind hollow nodes; the graph background. */
  background: string;
  /** Ring around the selected node. */
  ring: string;
  selectedIndex: number | null;
  avatars: AvatarStyle;
  /** Rows with a branch or tag label get a line from the label to their node. */
  labeled: readonly boolean[];
  /** Canvas pixels per CSS pixel, for sharp avatars. */
  pixelRatio: number;
  /** Canvas width in CSS pixels; bands end there. */
  width: number;
}

/** A vertical S-curve from (x1, y1) to (x2, y2), or a straight line. */
function curve(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.moveTo(x1, y1);
  if (x1 === x2) {
    ctx.lineTo(x2, y2);
  } else {
    const mid = (y1 + y2) / 2;
    ctx.bezierCurveTo(x1, mid, x2, mid, x2, y2);
  }
}

/** Leaves the node horizontally, turns down into lane x2 and ends at the row bottom. */
function lineOut(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, r: number) {
  ctx.moveTo(x1, y1);
  if (x1 === x2) {
    ctx.lineTo(x2, y2);
    return;
  }
  const radius = Math.min(r, Math.abs(x2 - x1), y2 - y1);
  ctx.lineTo(x2 - Math.sign(x2 - x1) * radius, y1);
  ctx.arcTo(x2, y1, x2, y1 + radius, radius);
  ctx.lineTo(x2, y2);
}

/** Comes down lane x1 from the row top, turns towards the node and ends in it. */
function lineIn(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, r: number) {
  ctx.moveTo(x1, y1);
  if (x1 === x2) {
    ctx.lineTo(x2, y2);
    return;
  }
  const radius = Math.min(r, Math.abs(x2 - x1), y2 - y1);
  ctx.lineTo(x1, y2 - radius);
  ctx.arcTo(x1, y2, x1 + Math.sign(x2 - x1) * radius, y2, radius);
  ctx.lineTo(x2, y2);
}

function drawAvatar(
  ctx: CanvasRenderingContext2D,
  row: GraphRow,
  x: number,
  y: number,
  radius: number,
  color: string,
  options: DrawOptions,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.clip();
  if (options.avatars === "identicon") {
    const size = Math.round(radius * 2 * options.pixelRatio);
    ctx.drawImage(identiconImage(row.authorEmail || row.authorName, size), x - radius, y - radius, radius * 2, radius * 2);
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.fillStyle = "#ffffff";
    ctx.font = `600 ${String(Math.round(radius * 0.85))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials(row.authorName), x, y + 0.5);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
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
  if (options.style === "compact") drawCompact(ctx, rows, firstIndex, options);
  else drawFull(ctx, rows, firstIndex, options);
}

function drawCompact(
  ctx: CanvasRenderingContext2D,
  rows: readonly (GraphRow | undefined)[],
  firstIndex: number,
  options: DrawOptions,
) {
  const { rowHeight: h, laneWidth: w, colors } = options;
  const x = (lane: number) => laneX(lane, w);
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
      if (edge.kind === "through") curve(ctx, x(edge.from), top, x(edge.to), bottom);
      else if (edge.kind === "in") curve(ctx, x(edge.from), top, x(edge.to), mid);
      else curve(ctx, x(edge.from), mid, x(edge.to), bottom);
      ctx.stroke();
    }
  });
  ctx.setLineDash([]);

  const radius = Math.max(3, Math.round(h * 0.2));
  rows.forEach((row, k) => {
    if (!row) return;
    const cx = x(row.lane);
    const cy = k * h + h / 2;
    const color = laneColor(colors, row.color);
    ctx.globalAlpha = row.matched === false ? 0.3 : 1;
    ctx.beginPath();
    if (row.kind === "workingTree" || row.parents.length > 1) {
      // Uncommitted changes and merge commits get a hollow node.
      if (row.kind === "workingTree") ctx.setLineDash([2, 2]);
      ctx.arc(cx, cy, row.kind === "workingTree" ? radius : radius - 1, 0, Math.PI * 2);
      ctx.fillStyle = options.background;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    if (firstIndex + k === options.selectedIndex) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
      ctx.strokeStyle = options.ring;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

function drawFull(
  ctx: CanvasRenderingContext2D,
  rows: readonly (GraphRow | undefined)[],
  firstIndex: number,
  options: DrawOptions,
) {
  const { rowHeight: h, laneWidth: w, colors } = options;
  const corner = w / 2;
  const x = (lane: number) => laneX(lane, w);

  // Bands and label connectors behind everything else.
  rows.forEach((row, k) => {
    if (!row) return;
    const color = laneColor(colors, row.color);
    const mid = k * h + h / 2;
    ctx.globalAlpha = row.matched === false ? 0.04 : 0.14;
    ctx.fillStyle = color;
    ctx.fillRect(x(row.lane), k * h + 1, options.width - x(row.lane), h - 2);
    if (options.labeled[k]) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, mid);
      ctx.lineTo(x(row.lane), mid);
      ctx.stroke();
    }
  });
  ctx.globalAlpha = 1;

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
      if (edge.kind === "through") lineOut(ctx, x(edge.from), top, x(edge.to), bottom, corner);
      else if (edge.kind === "in") lineIn(ctx, x(edge.from), top, x(edge.to), mid, corner);
      else lineOut(ctx, x(edge.from), mid, x(edge.to), bottom, corner);
      ctx.stroke();
    }
  });
  ctx.setLineDash([]);

  // Nodes on top of the lines.
  const avatarRadius = Math.max(5, Math.round(h * 0.36));
  rows.forEach((row, k) => {
    if (!row) return;
    const cx = x(row.lane);
    const cy = k * h + h / 2;
    const color = laneColor(colors, row.color);
    ctx.globalAlpha = row.matched === false ? 0.3 : 1;
    let radius: number;
    if (row.kind === "workingTree") {
      radius = avatarRadius - 2;
      ctx.beginPath();
      ctx.setLineDash([3, 2]);
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = options.background;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (row.parents.length > 1) {
      // Merge commits are small dots.
      radius = Math.max(3, Math.round(h * 0.16));
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      radius = avatarRadius;
      drawAvatar(ctx, row, cx, cy, radius, color, options);
    }
    if (firstIndex + k === options.selectedIndex) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
      ctx.strokeStyle = options.ring;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}
