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
      text: text.slice(start, newline === -1 ? end : newline),
      start,
      end,
    });
    start = end;
  }
  return out;
}

const label = (line: string) => line.slice(8);

/** The conflict blocks of a text, in order. Unclosed blocks are ignored. */
export function parseConflicts(text: string): ConflictBlock[] {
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
    for (; j < all.length; j++) {
      const line = all[j];
      if (!line) break;
      const body = text.slice(line.start, line.end);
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
      blocks.push({
        start: open.start,
        end: close.end,
        ours: ours.join(""),
        base: hasBase ? base.join("") : null,
        theirs: theirs.join(""),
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
