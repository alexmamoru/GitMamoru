/**
 * Drawing of the commit graph on a canvas. Pure functions of the row data:
 * the layout itself comes from the backend (`git::graph`).
 *
 * Two styles:
 * - full: a line changing lanes runs horizontally at the height of its commit
 *   and turns into the other lane with a rounded corner; commits show the
 *   author's picture in a ring of their lane colour, merge commits a small
 *   dot; rows get a faint band in their lane colour.
 * - compact: narrow lanes, S-shaped lane changes and plain dots.
 *
 * When the graph column is narrower than the graph, lines are cut at its
 * right edge, commits of the hidden lanes are drawn against that edge, and a
 * shadow marks it.
 */
import type { Edge } from "../../types/generated/Edge";
import type { GraphRow } from "../../types/generated/GraphRow";
import type { AvatarStyle, GraphStyle } from "../../stores/settingsModel";
import { identiconImage, initials } from "./avatar";
import { type TraceView, litEdge, litRow } from "./trace";

/** Lane colours, chosen to stay apart from each other in both themes. */
export const LANE_COLORS = {
  dark: [
    "#22a7f0",
    "#9b4dca",
    "#e83e8c",
    "#f0662c",
    "#f5c842",
    "#3fcf8e",
    "#2f7be5",
    "#d63a3a",
    "#16b9a6",
    "#c26bdb",
    "#8bc34a",
    "#ff9f43",
  ],
  /** The soft dark palette: the same hues, less saturated and less bright. */
  darkSoft: [
    "#2f9cc4",
    "#8a5bb8",
    "#c4578a",
    "#d07548",
    "#cfb04f",
    "#4fb383",
    "#3f78c9",
    "#bf5555",
    "#2fa496",
    "#a874c0",
    "#86ad54",
    "#d39150",
  ],
  light: [
    "#0b7fc0",
    "#7a2fab",
    "#c2216c",
    "#c94a12",
    "#b88a00",
    "#15935c",
    "#1d5fc4",
    "#b52828",
    "#0f8a7c",
    "#9a3fb8",
    "#5d8f22",
    "#c96f12",
  ],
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
  /** The shade at the right edge: "r, g, b" and how strong it is, by theme. */
  shade: { color: string; strength: number };
  /** Ring around the selected node. */
  ring: string;
  selectedIndex: number | null;
  /** Rows chosen together with Ctrl or Shift, highlighted like the selected one. */
  chosen?: (row: GraphRow) => boolean;
  avatars: AvatarStyle;
  /** The author's picture (from GitLab) to draw instead of the identicon. */
  picture?: (row: GraphRow) => CanvasImageSource | null;
  /** Canvas pixels per CSS pixel, for sharp avatars. */
  pixelRatio: number;
  /** Width of the graph column in CSS pixels. */
  width: number;
  /**
   * Shaded strip at the right of the column, ending in a marker in the lane
   * colour (full style). Commits are kept left of it.
   */
  gutter: number;
  /** Row of the checked-out commit, or null when it is not loaded. */
  headIndex: number | null;
  /**
   * Line colour from the uncommitted-changes row down to the checked-out
   * commit; that line is dashed. Null without that row.
   */
  wipColor: number | null;
  /**
   * Row where a merge joins that line above the checked-out commit (one of
   * HEAD's children): from there down the line is the merge's, solid, as in
   * the reference. Null when none joins it.
   */
  wipEnd?: number | null;
  /** Colour of the checked-out branch's line: drawn thicker, so it stands out. */
  headColor: number | null;
  /** Files are in conflict: the uncommitted-changes node is drawn small, as in the reference. */
  conflict: boolean;
  /** Commits with a branch or tag label: a thin line joins the label to the node. */
  labelled: ReadonlySet<string>;
  /** The highlighted branch: it is drawn brighter, everything else faded. */
  trace?: TraceView | null;
}

/** Opacity of lines that are not the highlighted branch's. */
const UNLIT_LINE_ALPHA = 0.22;
/** Opacity of commits left out, over the background colour. */
const DIM_NODE_ALPHA = 0.35;

/** A commit left out by the filter or by the highlighted branch. */
function dimmed(index: number, row: GraphRow, options: DrawOptions): boolean {
  return (
    row.matched === false ||
    (options.trace ? !litRow(options.trace, index) : false)
  );
}

/**
 * Sets the opacity of a node. A faded one first gets a solid disc in the
 * background colour: it becomes dull, and the lines do not show through it.
 */
function fadeNode(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  dim: boolean,
  background: string,
) {
  ctx.globalAlpha = 1;
  if (!dim) return;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = background;
  ctx.fill();
  ctx.globalAlpha = DIM_NODE_ALPHA;
}

/**
 * Calls `draw` for each edge with its line width and opacity set; the
 * highlighted branch's edges come last, over the others.
 */
function eachEdge(
  ctx: CanvasRenderingContext2D,
  rows: readonly (GraphRow | undefined)[],
  firstIndex: number,
  options: DrawOptions,
  draw: (row: GraphRow, k: number, edge: Edge) => void,
) {
  const { trace } = options;
  for (const lit of trace ? [false, true] : [false]) {
    rows.forEach((row, k) => {
      if (!row) return;
      for (const edge of row.edges) {
        if (trace && litEdge(trace, firstIndex + k, row, edge) !== lit) continue;
        ctx.lineWidth = lit ? 3.5 : lineWidthFor(edge.color, options);
        ctx.globalAlpha = trace && !lit ? UNLIT_LINE_ALPHA : 1;
        // Round ends of faded lines would overlap into dots between the rows.
        ctx.lineCap = trace && !lit ? "butt" : "round";
        draw(row, k, edge);
      }
    });
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = "round";
}

/** Width of lines; the checked-out branch's line is thicker. */
function lineWidthFor(color: number, options: DrawOptions): number {
  return color === options.headColor ? 3.5 : 2;
}

/** Distance of the checked-out commit's ring from its node. */
const HEAD_RING = 3.5;

/**
 * Marks the checked-out commit: a disc in the background colour hides the
 * lines under the node, and a thin ring in the lane colour follows the
 * node's own size with a small gap.
 */
function headRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  nodeRadius: number,
  color: string,
  background: string,
) {
  const ring = nodeRadius + HEAD_RING;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, ring + 1, 0, Math.PI * 2);
  ctx.fillStyle = background;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, ring, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

/** Gap between the dots of the line to uncommitted changes, in CSS pixels. */
const DOT_GAP = 4;

/**
 * Strokes the current path as round dots. The pattern is phased on the
 * absolute row position, so dots line up across rows and redraws.
 */
function strokeDotted(ctx: CanvasRenderingContext2D, absoluteTop: number) {
  const width = ctx.lineWidth;
  const cap = ctx.lineCap;
  ctx.lineWidth = 1.75;
  ctx.lineCap = "round";
  ctx.setLineDash([0, DOT_GAP]);
  ctx.lineDashOffset = absoluteTop % DOT_GAP;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.lineWidth = width;
  ctx.lineCap = cap;
}

/** A hollow circle drawn as evenly spaced round dots. */
/**
 * A stash node: a dotted square with a small box drawn in it, as in the
 * reference.
 */
function stashNode(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  half: number,
  color: string,
  background: string,
) {
  ctx.save();
  ctx.fillStyle = background;
  ctx.fillRect(cx - half, cy - half, half * 2, half * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([2, 2]);
  ctx.strokeRect(cx - half, cy - half, half * 2, half * 2);
  ctx.setLineDash([]);
  // The box: a lid and a body with a handle.
  const s = half * 0.55;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.rect(cx - s, cy - s * 0.55, s * 2, s * 0.45);
  ctx.moveTo(cx - s * 0.85, cy - s * 0.1);
  ctx.lineTo(cx - s * 0.85, cy + s * 0.8);
  ctx.lineTo(cx + s * 0.85, cy + s * 0.8);
  ctx.lineTo(cx + s * 0.85, cy - s * 0.1);
  ctx.moveTo(cx - s * 0.3, cy + s * 0.2);
  ctx.lineTo(cx + s * 0.3, cy + s * 0.2);
  ctx.stroke();
  ctx.restore();
}

function dottedCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  background: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = background;
  ctx.fill();
  const length = 2 * Math.PI * radius;
  const dots = Math.max(8, Math.round(length / 3.6));
  ctx.setLineDash([0, length / dots]);
  ctx.lineCap = "round";
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

/** Whether an edge belongs to the dashed line from uncommitted changes to HEAD. */
export function dashedEdge(
  index: number,
  row: GraphRow,
  edge: Edge,
  options: DrawOptions,
): boolean {
  // Another worktree's row is dotted through its own line only, which the
  // layout marks; lines of other lanes passing that row stay solid.
  if (row.kind === "workingTree" || edge.dashed) return true;
  const { wipColor, headIndex } = options;
  // Only the vertical line of that lane: a merge whose other parent is HEAD
  // joins it with an edge of the same colour, which stays solid.
  if (
    wipColor === null ||
    headIndex === null ||
    edge.color !== wipColor ||
    edge.from !== edge.to
  )
    return false;
  // Where a merge joins the line, the dotted part ends: below it the line is
  // the merge's own, down to HEAD.
  const end = options.wipEnd ?? null;
  if (end !== null && end < headIndex)
    return index < end || (index === end && edge.kind !== "out");
  return index < headIndex || (index === headIndex && edge.kind === "in");
}

/** Lines from the left edge to labelled commits, joining them to their labels. */
function drawHeadConnector(
  ctx: CanvasRenderingContext2D,
  rows: readonly (GraphRow | undefined)[],
  firstIndex: number,
  options: DrawOptions,
  nodeLeft: (row: GraphRow) => number,
  which: "labels" | "head",
) {
  // Thin, faint lines from every label, as in the reference, drawn under the
  // lanes; the checked-out branch gets a full line over them.
  rows.forEach((row, k) => {
    if (!row || row.kind !== "commit") return;
    const head = firstIndex + k === options.headIndex;
    if (which === "head" ? !head : head || !options.labelled.has(row.oid))
      return;
    const y = k * options.rowHeight + options.rowHeight / 2;
    ctx.save();
    ctx.strokeStyle = laneColor(options.colors, row.color);
    const dim = dimmed(firstIndex + k, row, options);
    ctx.globalAlpha = head
      ? options.trace && dim
        ? UNLIT_LINE_ALPHA
        : 1
      : dim
        ? 0.1
        : 0.25;
    ctx.lineWidth = head ? 2 : 1;
    ctx.beginPath();
    // Half-pixel offset keeps a 1 px line sharp.
    const line = head ? y : Math.round(y) + 0.5;
    ctx.moveTo(0, line);
    ctx.lineTo(nodeLeft(row), line);
    ctx.stroke();
    ctx.restore();
  });
}

/** Gutter of the full style at 100 % zoom, marker included. */
export const FULL_GUTTER = 28;
/** Height of a row band relative to the row. */
export const BAND_SHARE = 0.8;
/** Opacity of the selected row's highlight, in the graph and the text columns. */
export const SELECTED_ALPHA = 0.45;
const MARKER_WIDTH = 3;

/** Node centre: its lane, or against the right edge when that lane is cut off. */
export function nodeX(
  lane: number,
  laneWidth: number,
  width: number,
  radius: number,
): number {
  return Math.min(laneX(lane, laneWidth), width - radius - 3);
}

/**
 * Centre (from the column's left edge) and radius of a row's node, as drawn:
 * used to tell when the pointer is on it.
 */
export function nodeShape(
  row: GraphRow,
  options: Pick<
    DrawOptions,
    "style" | "rowHeight" | "laneWidth" | "width" | "gutter"
  >,
): { x: number; radius: number } {
  const { rowHeight: h, laneWidth: w } = options;
  if (options.style === "compact") {
    const radius = Math.max(3, Math.round(h * 0.2));
    return { x: nodeX(row.lane, w, options.width, radius), radius };
  }
  const avatar = Math.max(5, Math.round(h * 0.36));
  const radius =
    row.kind === "commit" && row.parents.length > 1
      ? Math.max(3, Math.round(h * 0.16))
      : avatar;
  return {
    x: nodeX(row.lane, w, options.width - options.gutter, avatar),
    radius,
  };
}

/** Whether some lane of these rows lies beyond the visible width. */
function overflows(
  rows: readonly (GraphRow | undefined)[],
  laneWidth: number,
  width: number,
): boolean {
  return rows.some(
    (row) =>
      row !== undefined &&
      (laneX(row.lane, laneWidth) > width ||
        row.edges.some(
          (e) => laneX(Math.max(e.from, e.to), laneWidth) > width,
        )),
  );
}

/** A shadow along the right edge, telling that the graph continues there. */
function drawEdgeShadow(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  shade: DrawOptions["shade"],
) {
  const size = 14;
  const gradient = ctx.createLinearGradient(width - size, 0, width, 0);
  gradient.addColorStop(0, `rgba(${shade.color}, 0)`);
  gradient.addColorStop(1, `rgba(${shade.color}, ${String(shade.strength * 0.7)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(width - size, 0, size, height);
}

/** A vertical S-curve from (x1, y1) to (x2, y2), or a straight line. */
function curve(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  ctx.moveTo(x1, y1);
  if (x1 === x2) {
    ctx.lineTo(x2, y2);
  } else {
    const mid = (y1 + y2) / 2;
    ctx.bezierCurveTo(x1, mid, x2, mid, x2, y2);
  }
}

/** Leaves the node horizontally, turns down into lane x2 and ends at the row bottom. */
function lineOut(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: number,
) {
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
function lineIn(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: number,
) {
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
    ctx.drawImage(
      options.picture?.(row) ??
        identiconImage(row.authorEmail || row.authorName, size),
      x - radius,
      y - radius,
      radius * 2,
      radius * 2,
    );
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

/** Lines first, then (callback) the nodes; the shadow goes between them. */
function withShadow(
  ctx: CanvasRenderingContext2D,
  rows: readonly (GraphRow | undefined)[],
  options: DrawOptions,
  drawNodes: () => void,
) {
  const limit = options.width - options.gutter;
  if (overflows(rows, options.laneWidth, limit)) {
    drawEdgeShadow(ctx, limit, rows.length * options.rowHeight, options.shade);
  }
  drawNodes();
}

function drawCompact(
  ctx: CanvasRenderingContext2D,
  rows: readonly (GraphRow | undefined)[],
  firstIndex: number,
  options: DrawOptions,
) {
  const { rowHeight: h, laneWidth: w, colors } = options;
  const x = (lane: number) => laneX(lane, w);
  drawHeadConnector(
    ctx,
    rows,
    firstIndex,
    options,
    (row) =>
      nodeX(row.lane, w, options.width, Math.max(3, Math.round(h * 0.2))),
    "labels",
  );
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  eachEdge(ctx, rows, firstIndex, options, (row, k, edge) => {
    const top = k * h;
    const mid = top + h / 2;
    const bottom = top + h;
    ctx.strokeStyle = laneColor(colors, edge.color);
    ctx.beginPath();
    if (edge.kind === "through")
      curve(ctx, x(edge.from), top, x(edge.to), bottom);
    else if (edge.kind === "in")
      curve(ctx, x(edge.from), top, x(edge.to), mid);
    else curve(ctx, x(edge.from), mid, x(edge.to), bottom);
    if (dashedEdge(firstIndex + k, row, edge, options))
      strokeDotted(
        ctx,
        (firstIndex + k) * h + (edge.kind === "out" ? h / 2 : 0),
      );
    else ctx.stroke();
  });
  ctx.setLineDash([]);

  const radius = Math.max(3, Math.round(h * 0.2));
  drawHeadConnector(
    ctx,
    rows,
    firstIndex,
    options,
    (row) => nodeX(row.lane, w, options.width, radius),
    "head",
  );
  withShadow(ctx, rows, options, () => {
    rows.forEach((row, k) => {
      if (!row) return;
      const cx = nodeX(row.lane, w, options.width, radius);
      const cy = k * h + h / 2;
      const color = laneColor(colors, row.color);
      const head = firstIndex + k === options.headIndex && row.kind === "commit";
      fadeNode(
        ctx,
        cx,
        cy,
        radius + 1 + (head ? HEAD_RING + 1 : 1),
        dimmed(firstIndex + k, row, options),
        options.background,
      );
      if (head) {
        headRing(
          ctx,
          cx,
          cy,
          row.parents.length > 1 ? radius - 1 : radius,
          color,
          options.background,
        );
      }
      ctx.beginPath();
      if (row.kind === "workingTree") {
        dottedCircle(
          ctx,
          cx,
          cy,
          options.conflict ? radius - 1 : radius + 1,
          color,
          options.background,
        );
      } else if (row.kind === "worktree") {
        dottedCircle(ctx, cx, cy, radius + 1, color, options.background);
      } else if (row.kind === "stash") {
        stashNode(ctx, cx, cy, radius + 2, color, options.background);
      } else if (row.parents.length > 1) {
        // Merge commits get a hollow node.
        ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
        ctx.fillStyle = options.background;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.stroke();
      } else {
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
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

  const avatarRadius = Math.max(5, Math.round(h * 0.36));
  // The graph ends where the empty gutter begins.
  const limit = options.width - options.gutter;
  const node = (lane: number) => nodeX(lane, w, limit, avatarRadius);

  const edge = options.width - (options.gutter > 0 ? MARKER_WIDTH : 0);

  // Bands from the commit to the marker, a little lower than the row so rows
  // stay apart; faint, except the selected row, whose band the text columns
  // continue (see `SELECTED_ALPHA`).
  rows.forEach((row, k) => {
    if (!row) return;
    const selected =
      firstIndex + k === options.selectedIndex ||
      (options.chosen?.(row) ?? false);
    const band = Math.round(h * BAND_SHARE);
    const head = firstIndex + k === options.headIndex;
    ctx.globalAlpha = selected
      ? SELECTED_ALPHA
      : dimmed(firstIndex + k, row, options)
        ? 0.03
        : options.trace?.commits.has(firstIndex + k)
          ? 0.3
          : head
            ? 0.22
            : 0.09;
    ctx.fillStyle = laneColor(colors, row.color);
    ctx.fillRect(
      node(row.lane),
      k * h + (h - band) / 2,
      Math.max(0, edge - node(row.lane)),
      band,
    );
  });
  ctx.globalAlpha = 1;

  drawHeadConnector(
    ctx,
    rows,
    firstIndex,
    options,
    (row) => node(row.lane),
    "labels",
  );
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  eachEdge(ctx, rows, firstIndex, options, (row, k, e) => {
    const top = k * h;
    const mid = top + h / 2;
    const bottom = top + h;
    ctx.strokeStyle = laneColor(colors, e.color);
    ctx.beginPath();
    if (e.kind === "through")
      lineOut(ctx, x(e.from), top, x(e.to), bottom, corner);
    else if (e.kind === "in")
      lineIn(ctx, x(e.from), top, x(e.to), mid, corner);
    else lineOut(ctx, x(e.from), mid, x(e.to), bottom, corner);
    if (dashedEdge(firstIndex + k, row, e, options))
      strokeDotted(ctx, (firstIndex + k) * h + (e.kind === "out" ? h / 2 : 0));
    else ctx.stroke();
  });
  ctx.setLineDash([]);
  drawHeadConnector(
    ctx,
    rows,
    firstIndex,
    options,
    (row) => node(row.lane),
    "head",
  );

  // The shade over the right of the column: bands and lines fade into it.
  if (options.gutter > 0) {
    const shade = ctx.createLinearGradient(limit, 0, edge, 0);
    const { color, strength } = options.shade;
    shade.addColorStop(0, `rgba(${color}, 0)`);
    shade.addColorStop(1, `rgba(${color}, ${String(strength)})`);
    ctx.fillStyle = shade;
    ctx.fillRect(limit, 0, edge - limit, rows.length * h);
  }

  // Nodes on top of the lines; with a gutter its shade already marks the cut.
  const nodes = (draw: () => void) => {
    if (options.gutter > 0) draw();
    else withShadow(ctx, rows, options, draw);
  };
  nodes(() => {
    rows.forEach((row, k) => {
      if (!row) return;
      const cx = node(row.lane);
      const cy = k * h + h / 2;
      const color = laneColor(colors, row.color);
      // Merge commits are small dots.
      const nodeRadius =
        row.parents.length > 1 ? Math.max(3, Math.round(h * 0.16)) : avatarRadius;
      const head = firstIndex + k === options.headIndex && row.kind === "commit";
      fadeNode(
        ctx,
        cx,
        cy,
        nodeRadius + (head ? HEAD_RING + 1 : 1),
        dimmed(firstIndex + k, row, options),
        options.background,
      );
      if (head) {
        headRing(ctx, cx, cy, nodeRadius, color, options.background);
      }
      let radius: number;
      if (row.kind === "workingTree") {
        radius = options.conflict
          ? Math.max(4, Math.round(h * 0.18))
          : avatarRadius - 1;
        dottedCircle(ctx, cx, cy, radius, color, options.background);
      } else if (row.kind === "worktree") {
        radius = avatarRadius - 1;
        dottedCircle(ctx, cx, cy, radius, color, options.background);
      } else if (row.kind === "stash") {
        radius = avatarRadius - 2;
        stashNode(ctx, cx, cy, radius, color, options.background);
      } else if (row.parents.length > 1) {
        radius = nodeRadius;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        radius = avatarRadius;
        drawAvatar(ctx, row, cx, cy, radius, color, options);
      }
      ctx.globalAlpha = 1;
    });
  });

  // Lane markers last, so the shade does not dim them.
  if (options.gutter > 0) {
    rows.forEach((row, k) => {
      if (!row) return;
      ctx.globalAlpha = dimmed(firstIndex + k, row, options) ? 0.3 : 1;
      ctx.fillStyle = laneColor(colors, row.color);
      ctx.fillRect(edge, k * h + 1, MARKER_WIDTH, h - 2);
    });
    ctx.globalAlpha = 1;
  }
}
