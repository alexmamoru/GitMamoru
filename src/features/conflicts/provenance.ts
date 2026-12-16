/**
 * Where each line of a hand-edited or agent-resolved output comes from, so
 * a resolution can be checked line by line: taken from A or B as it was,
 * taken and changed, in both sides, new, or still in conflict. Common lines
 * (outside the conflicts, unchanged) have no origin.
 */
import {
  type ConflictBlock,
  lineMap,
  parseConflicts,
  type Segment,
  sideLines,
} from "./markers";

export type Origin =
  | "a"
  | "b"
  | "both"
  | "aModified"
  | "bModified"
  | "new"
  | "unresolved";

/** Lines at least this similar to a side's line count as that line changed. */
const SIMILAR = 0.5;

/** Character-pair similarity of two lines (Dice), 0..1, ignoring indentation. */
export function similarity(a: string, b: string): number {
  const x = a.trim();
  const y = b.trim();
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) {
    const pair = x.slice(i, i + 2);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const pair = y.slice(i, i + 2);
    const left = pairs.get(pair) ?? 0;
    if (left > 0) {
      shared++;
      pairs.set(pair, left - 1);
    }
  }
  return (2 * shared) / (x.length - 1 + (y.length - 1));
}

function classify(line: string, block: ConflictBlock | undefined): Origin {
  if (!block) return "new";
  const ours = sideLines(block.ours);
  const theirs = sideLines(block.theirs);
  const inA = ours.some((l) => l.trimEnd() === line.trimEnd());
  const inB = theirs.some((l) => l.trimEnd() === line.trimEnd());
  if (inA && inB) return "both";
  if (inA) return "a";
  if (inB) return "b";
  const best = (side: string[]) =>
    side.reduce((most, l) => Math.max(most, similarity(l, line)), 0);
  const a = best(ours);
  const b = best(theirs);
  if (Math.max(a, b) < SIMILAR) return "new";
  return a >= b ? "aModified" : "bModified";
}

export function provenance(
  parts: readonly Segment[],
  output: string,
): (Origin | null)[] {
  const lines = output.split("\n");
  // The common text, line by line, with the part each line belongs to.
  const common: string[] = [];
  const partOf: number[] = [];
  parts.forEach((part, index) => {
    if (part.kind !== "text") return;
    for (const line of sideLines(part.text)) {
      common.push(line);
      partOf.push(index);
    }
  });
  const map = lineMap(common, lines);
  const matchedPart: (number | null)[] = lines.map(() => null);
  map.forEach((to, from) => {
    if (to !== null) matchedPart[to] = partOf[from] ?? null;
  });
  // The conflict in each place between common parts.
  const blockAfter = new Map<number, ConflictBlock>();
  let leading: ConflictBlock | undefined;
  parts.forEach((part, index) => {
    if (part.kind !== "conflict") return;
    const before = parts[index - 1];
    if (before?.kind === "text") blockAfter.set(index - 1, part.block);
    else if (index === 0) leading = part.block;
  });
  const nextPart: (number | null)[] = lines.map(() => null);
  let upcoming: number | null = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    nextPart[i] = upcoming;
    const part = matchedPart[i];
    if (part !== null && part !== undefined) upcoming = part;
  }
  const origins: (Origin | null)[] = [];
  let previous: number | null = null;
  lines.forEach((line, i) => {
    const part = matchedPart[i];
    if (part !== null && part !== undefined) {
      previous = part;
      origins.push(null);
      return;
    }
    if (line.trim() === "") {
      origins.push(null);
      return;
    }
    // Inside one common part: a hand edit of the common text.
    if (previous !== null && previous === nextPart[i]) {
      origins.push("new");
      return;
    }
    const block = previous === null ? leading : blockAfter.get(previous);
    origins.push(classify(line, block));
  });
  // Conflicts still marked in the output.
  let offset = 0;
  const starts = lines.map((line) => {
    const at = offset;
    offset += line.length + 1;
    return at;
  });
  for (const block of parseConflicts(output)) {
    lines.forEach((_, i) => {
      const at = starts[i] ?? 0;
      if (at >= block.start && at < block.end) origins[i] = "unresolved";
    });
  }
  return origins;
}
