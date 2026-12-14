/** Character ranges that differ between two versions of a line (DIFF-3). */
export interface Range {
  start: number;
  end: number;
}

/** Words, runs of spaces and single punctuation characters. */
export function tokenize(text: string): string[] {
  return text.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];
}

/** Longer lines are not compared word by word; the cost grows with length². */
const MAX_TOKENS = 400;

/**
 * Ranges of `before` and `after` that are not part of their longest common
 * token subsequence. Returns `null` when the lines are too long or too
 * different for word highlighting to help.
 */
export function wordDiff(before: string, after: string): { before: Range[]; after: Range[] } | null {
  const a = tokenize(before);
  const b = tokenize(after);
  if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) return null;
  // LCS table, one row at a time from the end.
  const lengths: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    const row = lengths[i] ?? [];
    const next = lengths[i + 1] ?? [];
    for (let j = b.length - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }

  const rangesA: Range[] = [];
  const rangesB: Range[] = [];
  const add = (ranges: Range[], start: number, end: number) => {
    const last = ranges[ranges.length - 1];
    if (last && last.end === start) last.end = end;
    else ranges.push({ start, end });
  };
  let i = 0;
  let j = 0;
  let posA = 0;
  let posB = 0;
  /** Characters of shared words (spaces do not count). */
  let shared = 0;
  while (i < a.length || j < b.length) {
    const ta = a[i];
    const tb = b[j];
    if (ta !== undefined && tb !== undefined && ta === tb) {
      if (ta.trim() !== "") shared += ta.length;
      posA += ta.length;
      posB += tb.length;
      i++;
      j++;
    } else if (tb === undefined || (ta !== undefined && (lengths[i + 1]?.[j] ?? 0) >= (lengths[i]?.[j + 1] ?? 0))) {
      const length = ta?.length ?? 0;
      add(rangesA, posA, posA + length);
      posA += length;
      i++;
    } else {
      add(rangesB, posB, posB + tb.length);
      posB += tb.length;
      j++;
    }
  }
  // Mostly different lines read better without word marks.
  const shortest = Math.min(before.replace(/\s/g, "").length, after.replace(/\s/g, "").length);
  if (shared === 0 || shared * 3 < shortest) return null;
  return { before: rangesA, after: rangesB };
}
