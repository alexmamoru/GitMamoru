/**
 * Lines that belong together in the three panes of the conflict view (A, B
 * and the output), so scrolling one pane keeps the others on the same place,
 * as in the reference: common text goes line for line; inside a conflict
 * each pane moves through its own part in proportion; a pane whose part is
 * empty (the code was removed on that side) waits at that place.
 */
import {
  conflictResult,
  type ConflictBlock,
  type Pick,
  type Segment,
} from "./markers";

export type PaneId = "a" | "b" | "output";

/** A piece of the file in each pane: where it starts and how many lines it has. */
export type Stretch = Record<PaneId, { start: number; count: number }>;

function lineCount(text: string): number {
  return (
    (text.match(/\n/g)?.length ?? 0) +
    (text !== "" && !text.endsWith("\n") ? 1 : 0)
  );
}

/** The stretches of a file: common text and conflicts, in order. */
export function stretches(
  parts: readonly Segment[],
  picks: readonly Pick[],
): Stretch[] {
  const out: Stretch[] = [];
  const at = { a: 0, b: 0, output: 0 };
  let conflict = 0;
  for (const part of parts) {
    let counts: Record<PaneId, number>;
    if (part.kind === "text") {
      const n = lineCount(part.text);
      counts = { a: n, b: n, output: n };
    } else {
      const block: ConflictBlock = part.block;
      counts = {
        a: lineCount(block.ours),
        b: lineCount(block.theirs),
        output: lineCount(conflictResult(block, picks[conflict] ?? [], "base")),
      };
      conflict++;
    }
    out.push({
      a: { start: at.a, count: counts.a },
      b: { start: at.b, count: counts.b },
      output: { start: at.output, count: counts.output },
    });
    at.a += counts.a;
    at.b += counts.b;
    at.output += counts.output;
  }
  return out;
}

/**
 * The line of pane `to` that matches line `line` (fractional, as scrolled)
 * of pane `from`.
 */
export function alignedLine(
  list: readonly Stretch[],
  from: PaneId,
  to: PaneId,
  line: number,
): number {
  let last: Stretch | undefined;
  for (const stretch of list) {
    const source = stretch[from];
    // A stretch empty in the source pane is passed over: its place is a point.
    if (source.count === 0) continue;
    last = stretch;
    if (line < source.start + source.count) {
      const fraction = Math.max(0, (line - source.start) / source.count);
      const target = stretch[to];
      return target.start + fraction * target.count;
    }
  }
  if (!last) return line;
  // Below the end: as far below the end in the other pane.
  return (
    last[to].start + last[to].count + (line - last[from].start - last[from].count)
  );
}

/**
 * Scrolling a pane to put `line` a third of the way down, as the user
 * did not do it: `quiet` makes the pane's next scroll event not count as
 * the user's (nothing is set when the pane is already there).
 */
export function scrollQuietly(
  element: HTMLElement,
  line: number,
  lineHeight: number,
  quiet: { current: boolean },
): void {
  const most = element.scrollHeight - element.clientHeight;
  const top = Math.max(
    0,
    Math.min(most, line * lineHeight - element.clientHeight / 3),
  );
  if (Math.abs(element.scrollTop - top) < 1) return;
  quiet.current = true;
  element.scrollTop = top;
}

/** The line a third of the way down a scrolled pane (fractional). */
export function anchorLine(element: HTMLElement, lineHeight: number): number {
  return (element.scrollTop + element.clientHeight / 3) / lineHeight;
}
