/**
 * Conflict blocks in a file as Git writes them:
 *
 *     <<<<<<< ours-label
 *     current side
 *     ||||||| base-label        (only with merge.conflictStyle = diff3 / zdiff3)
 *     common ancestor
 *     =======
 *     incoming side
 *     >>>>>>> theirs-label
 */

export interface ConflictBlock {
  /** Offset of the `<<<<<<<` line in the text. */
  start: number;
  /** Offset just after the `>>>>>>>` line (and its newline). */
  end: number;
  ours: string;
  base: string | null;
  theirs: string;
  oursLabel: string;
  theirsLabel: string;
  /**
   * The common ancestor's lines when Git did not write them in the file
   * (found with `git merge-file --diff3`): shown, never saved.
   */
  ancestor?: string | null;
}

export type Choice = "ours" | "theirs" | "both" | "bothTheirsFirst" | "base";

interface Line {
  text: string;
  start: number;
  /** Offset after the line's newline. */
  end: number;
}

function lines(text: string): Line[] {
  const out: Line[] = [];
  let start = 0;
  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline + 1;
    out.push({
      // Files with Windows line endings have them after the markers too.
      text: text
        .slice(start, newline === -1 ? end : newline)
        .replace(/\r$/, ""),
      start,
      end,
    });
    start = end;
  }
  return out;
}

/** The text with `\n` only, when all its lines end with `\r\n`; else `null`. */
export function fromWindows(text: string): string | null {
  return /\r\n/.test(text) && !/(^|[^\r])\n/.test(text)
    ? text.replaceAll("\r\n", "\n")
    : null;
}

const label = (line: string) => line.slice(8);

/** Both versions of the file that were merged; `null` for a deleted one. */
export interface Versions {
  ours: string | null;
  theirs: string | null;
}

/** Whether `part` is some whole lines of `file`. */
function hasLines(file: string, part: string): boolean {
  if (part === "") return true;
  const whole = `\n${file}${file.endsWith("\n") ? "" : "\n"}`;
  return whole.includes(`\n${part}`);
}

/**
 * The parts of a conflict whose text has lines that look like markers
 * themselves, such as a heading underlined with seven "=": the division
 * where each part is in its version of the file, or `null` when none is.
 */
function divide(
  inner: readonly { line: string; body: string }[],
  around: readonly [before: string, after: string],
  { ours, theirs }: Versions,
): { ours: string; base: string | null; theirs: string } | null {
  const join = (from: number, to: number) =>
    inner
      .slice(from, to)
      .map((item) => item.body)
      .join("");
  const bar = inner.findIndex((item) => item.line.startsWith("|||||||"));
  const starts = bar === -1 ? [-1] : [bar, -1];
  // First with the lines around the conflict, which are usually common.
  for (const [before, after] of [around, ["", ""]] as const) {
    for (const from of starts) {
      for (let at = from + 1; at < inner.length; at++) {
        if (inner[at]?.line !== "=======") continue;
        const first = join(0, from === -1 ? at : from);
        const second = join(at + 1, inner.length);
        if (
          hasLines(ours ?? "", before + first + after) &&
          hasLines(theirs ?? "", before + second + after)
        )
          return {
            ours: first,
            base: from === -1 ? null : join(from + 1, at),
            theirs: second,
          };
      }
    }
  }
  return null;
}

/** Without the newline that Git adds when a version ends without one. */
function asInFile(part: string, file: string | null, last: boolean): string {
  return last && file && !file.endsWith("\n") ? part.replace(/\n$/, "") : part;
}

/**
 * The conflict blocks of a text, in order. Unclosed blocks are ignored. With
 * the merged `versions`, lines of the file that look like markers are told
 * from Git's.
 */
export function parseConflicts(text: string, versions?: Versions): ConflictBlock[] {
  const blocks: ConflictBlock[] = [];
  const all = lines(text);
  let i = 0;
  while (i < all.length) {
    const open = all[i];
    if (!open?.text.startsWith("<<<<<<<")) {
      i++;
      continue;
    }
    let j = i + 1;
    const ours: string[] = [];
    const base: string[] = [];
    const theirs: string[] = [];
    let part: "ours" | "base" | "theirs" = "ours";
    let hasBase = false;
    let close: Line | undefined;
    let separators = 0;
    for (; j < all.length; j++) {
      const line = all[j];
      if (!line) break;
      const body = text.slice(line.start, line.end);
      if (line.text === "=======") separators++;
      if (part === "ours" && line.text.startsWith("|||||||")) {
        part = "base";
        hasBase = true;
      } else if (part !== "theirs" && line.text === "=======") {
        part = "theirs";
      } else if (part === "theirs" && line.text.startsWith(">>>>>>>")) {
        close = line;
        break;
      } else if (line.text.startsWith("<<<<<<<")) {
        break; // A new block before this one closed: not a conflict.
      } else {
        (part === "ours" ? ours : part === "base" ? base : theirs).push(body);
      }
    }
    if (close) {
      const body = (line?: Line) => (line ? text.slice(line.start, line.end) : "");
      const inner = () =>
        all.slice(i + 1, j).map((line) => ({ line: line.text, body: body(line) }));
      const around = [body(all[i - 1]), body(all[j + 1])] as const;
      const found = (separators > 1 && versions && divide(inner(), around, versions)) || {
        ours: ours.join(""),
        base: hasBase ? base.join("") : null,
        theirs: theirs.join(""),
      };
      const last = close.end === text.length;
      blocks.push({
        start: open.start,
        end: close.end,
        ours: asInFile(found.ours, versions?.ours ?? null, last),
        base: found.base,
        theirs: asInFile(found.theirs, versions?.theirs ?? null, last),
        oursLabel: label(open.text),
        theirsLabel: label(close.text),
      });
      i = j + 1;
    } else {
      i = j;
    }
  }
  return blocks;
}

/** The text with one block replaced by the chosen side(s). */
export function resolveBlock(
  text: string,
  block: ConflictBlock,
  choice: Choice,
): string {
  const replacement =
    choice === "ours"
      ? block.ours
      : choice === "theirs"
        ? block.theirs
        : choice === "base"
          ? (block.base ?? "")
          : choice === "both"
            ? joinParts(block.ours, block.theirs)
            : joinParts(block.theirs, block.ours);
  return text.slice(0, block.start) + replacement + text.slice(block.end);
}

/** Two sides one after the other, each on its own lines. */
function joinParts(first: string, second: string): string {
  if (first === "" || first.endsWith("\n")) return first + second;
  return `${first}\n${second}`;
}

/** Line number (0-based) of an offset, to scroll to a block. */
export function lineOf(text: string, offset: number): number {
  let count = 0;
  for (let i = 0; i < offset && i < text.length; i++)
    if (text[i] === "\n") count++;
  return count;
}

/** A merged file split into common text and conflict blocks, in order. */
export type Segment =
  { kind: "text"; text: string } | { kind: "conflict"; block: ConflictBlock };

export function segments(text: string, versions?: Versions): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const block of parseConflicts(text, versions)) {
    if (block.start > at)
      out.push({ kind: "text", text: text.slice(at, block.start) });
    out.push({ kind: "conflict", block });
    at = block.end;
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}

/** A side of a conflict: the current one (A) or the incoming one (B). */
export type Side = "ours" | "theirs";

/** A whole side, or one line of a side (0-based within that side of the conflict). */
export type PickItem = Side | { side: Side; line: number };

/**
 * What of a conflict goes into the result, in the order it was chosen (as in
 * the reference: B then A puts B's lines first): whole sides or single
 * lines. Empty keeps the conflict.
 */
export type Pick = PickItem[];

/** The lines of one side of a conflict, without their newlines. */
export function sideLines(text: string): string[] {
  if (text === "") return [];
  return text.replace(/\n$/, "").split("\n");
}

const isLine = (item: PickItem, side: Side): item is { side: Side; line: number } =>
  typeof item !== "string" && item.side === side;

/** Whether one line of a side is in the result (alone, or with its whole side). */
export function lineTaken(pick: Pick, side: Side, line: number): boolean {
  return pick.includes(side) || pick.some((item) => isLine(item, side) && item.line === line);
}

/**
 * Adds or removes one line of a side. With the whole side taken, removing a
 * line keeps the side's other lines, each on its own.
 */
export function toggleLine(pick: Pick, block: ConflictBlock, side: Side, line: number): Pick {
  const at = pick.indexOf(side);
  if (at !== -1) {
    const rest = sideLines(block[side])
      .map((_, i) => ({ side, line: i }))
      .filter((item) => item.line !== line);
    return [...pick.slice(0, at), ...rest, ...pick.slice(at + 1)];
  }
  if (pick.some((item) => isLine(item, side) && item.line === line))
    return pick.filter((item) => !(isLine(item, side) && item.line === line));
  return [...pick, { side, line }];
}

/** Picks compared by value (line items are objects). */
export function samePick(a: Pick, b: Pick): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The text of one side: common parts and that side of every conflict. */
export function sideText(parts: readonly Segment[], side: Side): string {
  return parts
    .map((part) => (part.kind === "text" ? part.text : part.block[side]))
    .join("");
}

/**
 * Adds or removes a whole side, keeping the order of choice; single lines
 * of that side give way to it.
 */
export function togglePick(pick: Pick, side: Side): Pick {
  if (pick.includes(side)) return pick.filter((item) => item !== side);
  return [...pick.filter((item) => !isLine(item, side)), side];
}

function markers(block: ConflictBlock): string {
  const line = (part: string) => (part === "" || part.endsWith("\n") ? part : `${part}\n`);
  const base = block.base !== null ? `||||||| base\n${line(block.base)}` : "";
  return `<<<<<<< ${block.oursLabel}\n${line(block.ours)}${base}=======\n${line(block.theirs)}>>>>>>> ${block.theirsLabel}\n`;
}

/**
 * What an unresolved conflict shows: its markers (what is saved, so the
 * conflict is not lost), or, for display, the common ancestor's lines as the
 * reference shows them (markers when the ancestor is not known).
 */
export type Unresolved = "markers" | "base";

/** What one conflict contributes to the result. */
export function conflictResult(
  block: ConflictBlock,
  pick: Pick,
  unresolved: Unresolved = "markers",
): string {
  if (pick.length === 0)
    return unresolved === "base" && (block.base ?? block.ancestor) != null
      ? (block.base ?? block.ancestor ?? "")
      : markers(block);
  return pick
    .map((item) =>
      typeof item === "string"
        ? block[item]
        : `${sideLines(block[item.side])[item.line] ?? ""}\n`,
    )
    .reduce((all, text) => joinSides(all, text), "");
}

/**
 * The result for the chosen sides. A conflict with no side chosen keeps its
 * markers, so it is still visible and still counted as unresolved.
 */
export function composeResult(
  parts: readonly Segment[],
  picks: readonly Pick[],
  unresolved: Unresolved = "markers",
): string {
  let conflict = 0;
  return parts
    .map((part) =>
      part.kind === "text"
        ? part.text
        : conflictResult(part.block, picks[conflict++] ?? [], unresolved),
    )
    .join("");
}

/**
 * Gives each conflict of `parts` the common ancestor's lines from the same
 * file merged again with them (`git merge-file --diff3`), when both have the
 * same conflicts in the same order.
 */
export function withBase(
  parts: Segment[],
  mergedBase: string | null,
  versions?: Versions,
): Segment[] {
  if (!mergedBase) return parts;
  const bases = parseConflicts(mergedBase, versions);
  const count = parts.filter((p) => p.kind === "conflict").length;
  if (bases.length !== count) return parts;
  let i = 0;
  return parts.map((part) => {
    if (part.kind !== "conflict") return part;
    const found = bases[i++];
    const same =
      found !== undefined &&
      found.ours === part.block.ours &&
      found.theirs === part.block.theirs;
    return same && part.block.base === null
      ? { kind: "conflict", block: { ...part.block, ancestor: found.base } }
      : part;
  });
}

function joinSides(first: string, second: string): string {
  if (first === "" || first.endsWith("\n")) return first + second;
  return `${first}\n${second}`;
}

/**
 * Lines (0-based) where each conflict starts in a text made of `parts`, with
 * the length in lines of what each conflict contributes. `contribution`
 * gives the text a conflict adds.
 */
export function conflictLines(
  parts: readonly Segment[],
  contribution: (block: ConflictBlock, index: number) => string,
): { start: number; count: number }[] {
  const out: { start: number; count: number }[] = [];
  let line = 0;
  let conflict = 0;
  const lineCount = (text: string) =>
    (text.match(/\n/g)?.length ?? 0) +
    (text !== "" && !text.endsWith("\n") ? 1 : 0);
  for (const part of parts) {
    if (part.kind === "text") {
      line += lineCount(part.text);
      continue;
    }
    const text = contribution(part.block, conflict++);
    const count = lineCount(text);
    out.push({ start: line, count });
    line += count;
  }
  return out;
}

/** Lines that both texts have exactly once, in the same order in both. */
function commonUnique(
  a: readonly string[],
  b: readonly string[],
): (readonly [number, number])[] {
  const places = (lines: readonly string[]) => {
    const at = new Map<string, number>();
    lines.forEach((line, i) => at.set(line, at.has(line) ? -1 : i));
    return at;
  };
  const inA = places(a);
  const inB = places(b);
  // The longest run rising in both: each pair knows the one before it.
  interface Pair {
    at: readonly [number, number];
    before: Pair | undefined;
  }
  const ends: Pair[] = [];
  a.forEach((line, i) => {
    const j = inB.get(line) ?? -1;
    if (j < 0 || inA.get(line) !== i) return;
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((ends[middle]?.at[1] ?? 0) < j) low = middle + 1;
      else high = middle;
    }
    ends[low] = { at: [i, j], before: ends[low - 1] };
  });
  const out: (readonly [number, number])[] = [];
  for (let pair = ends.at(-1); pair; pair = pair.before) out.push(pair.at);
  return out.reverse();
}

/** Largest middle part (lines × lines) compared exactly at once. */
const MAX_DIFF_CELLS = 4_000_000;

/**
 * For each line of `from`, the index of the same unchanged line in `to`, or
 * null when it was edited or removed. Common lines at the start and end are
 * matched directly (hand edits are usually small); the rest by longest common
 * subsequence.
 */
export function lineMap(
  from: readonly string[],
  to: readonly string[],
): (number | null)[] {
  const map: (number | null)[] = from.map(() => null);
  let head = 0;
  while (head < from.length && head < to.length && from[head] === to[head]) {
    map[head] = head;
    head++;
  }
  let tail = 0;
  while (
    tail < from.length - head &&
    tail < to.length - head &&
    from[from.length - 1 - tail] === to[to.length - 1 - tail]
  ) {
    map[from.length - 1 - tail] = to.length - 1 - tail;
    tail++;
  }
  const a = from.slice(head, from.length - tail);
  const b = to.slice(head, to.length - tail);
  if (a.length === 0 || b.length === 0) return map;
  if (a.length * b.length > MAX_DIFF_CELLS) {
    // Too much to compare at once: between lines that are there only once.
    let [fromA, fromB] = [0, 0];
    const anchors = commonUnique(a, b);
    if (anchors.length === 0) return map;
    for (const [atA, atB] of [...anchors, [a.length, b.length] as const]) {
      lineMap(a.slice(fromA, atA), b.slice(fromB, atB)).forEach((to, i) => {
        if (to !== null) map[head + fromA + i] = head + fromB + to;
      });
      if (atA < a.length) map[head + atA] = head + atB;
      [fromA, fromB] = [atA + 1, atB + 1];
    }
    return map;
  }
  // Longest common subsequence table, filled from the end.
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(
              table[(i + 1) * width + j] ?? 0,
              table[i * width + j + 1] ?? 0,
            );
    }
  }
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      map[head + i] = head + j;
      i++;
      j++;
    } else if (
      (table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)
    ) {
      i++;
    } else {
      j++;
    }
  }
  return map;
}

/**
 * Replaces, in a hand-edited result, the part that a conflict occupies in the
 * composed result (lines `start` to `start + count`) by `replacement`. The
 * part is found between the nearest unchanged lines around it, so edits made
 * elsewhere are kept.
 */
export function replaceRegion(
  composed: readonly string[],
  edited: readonly string[],
  start: number,
  count: number,
  replacement: readonly string[],
): string[] {
  const map = lineMap(composed, edited);
  // The conflict's lines are untouched: replace exactly them.
  const own = map.slice(start, start + count);
  const first = own[0];
  if (
    count > 0 &&
    first !== null &&
    first !== undefined &&
    own.every((to, k) => to === first + k)
  ) {
    return [
      ...edited.slice(0, first),
      ...replacement,
      ...edited.slice(first + count),
    ];
  }
  let before = -1;
  for (let line = start - 1; line >= 0; line--) {
    const to = map[line];
    if (to !== null && to !== undefined) {
      before = to;
      break;
    }
  }
  let after = edited.length;
  for (let line = start + count; line < composed.length; line++) {
    const to = map[line];
    if (to !== null && to !== undefined) {
      after = to;
      break;
    }
  }
  return [
    ...edited.slice(0, before + 1),
    ...replacement,
    ...edited.slice(after),
  ];
}
