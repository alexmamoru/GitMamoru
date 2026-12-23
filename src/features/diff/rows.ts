/**
 * Display rows of a file diff, for the unified and the side-by-side layout.
 * Pure functions of the parsed diff, so they can be tested without a DOM.
 */
import type { DiffLine } from "../../types/generated/DiffLine";
import type { FileDiff } from "../../types/generated/FileDiff";

/** Position of a line in the diff: hunk index and line index within it. */
export interface LineRef {
  hunk: number;
  line: number;
}

export function lineKey(ref: LineRef): string {
  return `${String(ref.hunk)}:${String(ref.line)}`;
}

export interface Side {
  ref: LineRef;
  line: DiffLine;
}

export type Row =
  | { type: "hunk"; hunk: number; header: string; gap: number }
  | { type: "line"; side: Side }
  | { type: "pair"; left: Side | null; right: Side | null };

function header(diff: FileDiff, index: number): string {
  const hunk = diff.hunks[index];
  if (!hunk) return "";
  const range = `@@ -${String(hunk.oldStart)},${String(hunk.oldLines)} +${String(hunk.newStart)},${String(hunk.newLines)} @@`;
  return hunk.section ? `${range} ${hunk.section}` : range;
}

/** Unchanged lines hidden before hunk `index` (0 when unknown or none). */
function gapBefore(diff: FileDiff, index: number): number {
  const hunk = diff.hunks[index];
  if (!hunk) return 0;
  const previous = diff.hunks[index - 1];
  const end = previous ? previous.oldStart + previous.oldLines : 1;
  return Math.max(0, hunk.oldStart - end);
}

export function unifiedRows(diff: FileDiff): Row[] {
  const rows: Row[] = [];
  diff.hunks.forEach((hunk, h) => {
    rows.push({
      type: "hunk",
      hunk: h,
      header: header(diff, h),
      gap: gapBefore(diff, h),
    });
    hunk.lines.forEach((line, i) => {
      rows.push({ type: "line", side: { ref: { hunk: h, line: i }, line } });
    });
  });
  return rows;
}

/**
 * Side-by-side rows: context on both sides, and within each block of
 * changes the removed lines next to the added ones, in order.
 */
export function splitRows(diff: FileDiff): Row[] {
  const rows: Row[] = [];
  diff.hunks.forEach((hunk, h) => {
    rows.push({
      type: "hunk",
      hunk: h,
      header: header(diff, h),
      gap: gapBefore(diff, h),
    });
    let removed: Side[] = [];
    let added: Side[] = [];
    const flush = () => {
      for (let k = 0; k < Math.max(removed.length, added.length); k++) {
        rows.push({
          type: "pair",
          left: removed[k] ?? null,
          right: added[k] ?? null,
        });
      }
      removed = [];
      added = [];
    };
    hunk.lines.forEach((line, i) => {
      const side = { ref: { hunk: h, line: i }, line };
      if (line.kind === "removed") {
        if (added.length > 0) flush();
        removed.push(side);
      } else if (line.kind === "added") {
        added.push(side);
      } else {
        flush();
        rows.push({ type: "pair", left: side, right: side });
      }
    });
    flush();
  });
  return rows;
}

/**
 * Pairs each removed line with the added line at the same position of its
 * change block, for word-level highlighting in the unified layout.
 */
export function partners(diff: FileDiff): Map<string, DiffLine> {
  const map = new Map<string, DiffLine>();
  for (const row of splitRows(diff)) {
    if (
      row.type === "pair" &&
      row.left &&
      row.right &&
      row.left !== row.right
    ) {
      map.set(lineKey(row.left.ref), row.right.line);
      map.set(lineKey(row.right.ref), row.left.line);
    }
  }
  return map;
}

/** Row indexes of hunk headers, for previous/next change navigation. */
export function hunkRows(rows: readonly Row[]): number[] {
  return rows.flatMap((row, index) => (row.type === "hunk" ? [index] : []));
}

/** Whether a row shows an added or removed line. */
export function changedRow(row: Row | undefined): boolean {
  const changed = (side: Side | null) =>
    side !== null && side.line.kind !== "context";
  if (!row) return false;
  return row.type === "line"
    ? changed(row.side)
    : row.type === "pair" && (changed(row.left) || changed(row.right));
}

/** First displayed row of each contiguous block of additions and deletions. */
export function changeRows(rows: readonly Row[]): number[] {
  const starts: number[] = [];
  let inside = false;
  rows.forEach((row, index) => {
    const next = changedRow(row);
    if (next && !inside) starts.push(index);
    inside = next;
  });
  return starts;
}

/** Browsers show a tab up to the next multiple of 8 columns. */
const TAB_SIZE = 8;

/** Columns of the widest line of a diff, tabs expanded, for horizontal scrolling. */
export function widestLine(diff: FileDiff): number {
  let widest = 0;
  for (const hunk of diff.hunks) {
    for (const line of hunk.lines) {
      let columns = 0;
      for (const char of line.text)
        columns =
          char === "\t"
            ? (Math.floor(columns / TAB_SIZE) + 1) * TAB_SIZE
            : columns + 1;
      if (columns > widest) widest = columns;
    }
  }
  return widest;
}
