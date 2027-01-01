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

/**
 * A line's origin; for a line taken from a side and changed, the side's line
 * it came from.
 */
export interface LineOrigin {
  origin: Origin;
  source?: string;
}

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

function classify(line: string, block: ConflictBlock | undefined): LineOrigin {
  if (!block) return { origin: "new" };
  const ours = sideLines(block.ours);
  const theirs = sideLines(block.theirs);
  const inA = ours.some((l) => l.trimEnd() === line.trimEnd());
  const inB = theirs.some((l) => l.trimEnd() === line.trimEnd());
  if (inA && inB) return { origin: "both" };
  if (inA) return { origin: "a" };
  if (inB) return { origin: "b" };
  const best = (side: string[]) =>
    side.reduce(
      (most, l) => {
        const score = similarity(l, line);
        return score > most.score ? { score, line: l } : most;
      },
      { score: 0, line: "" },
    );
  const a = best(ours);
  const b = best(theirs);
  if (Math.max(a.score, b.score) < SIMILAR) return { origin: "new" };
  return a.score >= b.score
    ? { origin: "aModified", source: a.line }
    : { origin: "bModified", source: b.line };
}

/** Words, spaces and single signs: the units a changed line is compared in. */
function tokens(text: string): string[] {
  return text.match(/\w+|\s+|[^\w\s]/g) ?? [];
}

/**
 * What changed from `source` to `line`, word by word: the ranges (start,
 * end) of `line` that are new, and of `source` that are gone.
 */
export function wordChanges(
  source: string,
  line: string,
): { added: [number, number][]; removed: [number, number][] } {
  const a = tokens(source);
  const b = tokens(line);
  // Longest common subsequence of tokens, in a flat table.
  const width = b.length + 1;
  const table = new Int32Array((a.length + 1) * width);
  const cell = (i: number, j: number) => table[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i * width + j] =
        a[i] === b[j]
          ? cell(i + 1, j + 1) + 1
          : Math.max(cell(i + 1, j), cell(i, j + 1));
  const keptA = new Set<number>();
  const keptB = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      keptA.add(i++);
      keptB.add(j++);
    } else if (cell(i + 1, j) >= cell(i, j + 1)) i++;
    else j++;
  }
  const ranges = (list: string[], kept: Set<number>) => {
    const text = list.join("");
    const out: [number, number][] = [];
    let at = 0;
    list.forEach((token, index) => {
      const end = at + token.length;
      if (!kept.has(index) && token.trim() !== "") {
        const last = out.at(-1);
        // Ranges separated only by spaces become one.
        if (last && text.slice(last[1], at).trim() === "") last[1] = end;
        else out.push([at, end]);
      }
      at = end;
    });
    return out;
  };
  return { added: ranges(b, keptB), removed: ranges(a, keptA) };
}

export function provenance(
  parts: readonly Segment[],
  output: string,
): (LineOrigin | null)[] {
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
  // Both without the empty line after the last newline.
  const map = lineMap(common, sideLines(output));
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
  const origins: (LineOrigin | null)[] = [];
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
      origins.push({ origin: "new" });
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
      if (at >= block.start && at < block.end)
        origins[i] = { origin: "unresolved" };
    });
  }
  return origins;
}
