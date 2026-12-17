/** Finding text in displayed lines and marking it in their HTML (DIFF-12). */

/** A displayed line; side by side there are two per row. */
export interface FindLine {
  row: number;
  /** Tells lines of one row apart, e.g. "left" and "right". */
  column: string;
  text: string;
}

export interface Match {
  row: number;
  column: string;
  start: number;
  end: number;
}

/** More matches than this are not counted: nobody steps through them. */
export const MAX_MATCHES = 10_000;

export function findMatches(
  lines: readonly FindLine[],
  query: string,
  matchCase: boolean,
): Match[] {
  if (query === "") return [];
  const pattern = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    matchCase ? "gu" : "giu",
  );
  const found: Match[] = [];
  for (const { row, column, text } of lines) {
    pattern.lastIndex = 0;
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
      found.push({ row, column, start: m.index, end: m.index + m[0].length });
      if (found.length >= MAX_MATCHES) return found;
    }
  }
  return found;
}

/** The match to start from: the first one at or below `row`, else the first. */
export function matchFrom(matches: readonly Match[], row: number): number {
  const index = matches.findIndex((m) => m.row >= row);
  return index === -1 ? 0 : index;
}

/**
 * Puts `<mark>` around the ranges of a line's text in its HTML. The HTML
 * holds escaped text and tags only; a range over several tags gets a mark in
 * each piece of text, so the tags stay properly nested. No text is added.
 */
export function markHtml(
  html: string,
  ranges: readonly { start: number; end: number; current: boolean }[],
): string {
  if (ranges.length === 0) return html;
  let out = "";
  let position = 0;
  let next = 0;
  let open = false;
  const close = () => {
    if (open) out += "</mark>";
    open = false;
  };
  // A tag, an entity (one character of the text) or a single character.
  const token = /<[^>]*>|&[^;\s]+;|[^]/g;
  for (let m = token.exec(html); m; m = token.exec(html)) {
    const [piece] = m;
    if (piece.length > 1 && piece.startsWith("<")) {
      close();
      out += piece;
      continue;
    }
    let range = ranges[next];
    if (range && position >= range.end) {
      close();
      range = ranges[++next];
    }
    if (range && position >= range.start && !open) {
      out += range.current ? '<mark data-current="true">' : "<mark>";
      open = true;
    }
    out += piece;
    position += 1;
  }
  close();
  return out;
}
