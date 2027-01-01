import {
  type KeyboardEvent,
  forwardRef,
  useDeferredValue,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { escapeHtml, highlightLines } from "../diff/highlight";
import { anchorLine, scrollQuietly } from "./align";
import { LINE_HEIGHT } from "./CodePane";
import { Pencil } from "lucide-react";

const MARKER = /^(<{7}|={7}|>{7}|\|{7})( |$)/;

/**
 * Highlights code that may still hold conflict markers: they are left out of
 * the highlighting (in PHP "<<<" starts a heredoc and would colour the rest
 * of the file as a string) and shown as plain text.
 */
export function highlightWithMarkers(value: string, language: string): string[] {
  const lines = value.split("\n");
  const isMarker = lines.map((line) => MARKER.test(line));
  if (!isMarker.some(Boolean)) return highlightLines(value, language);
  const html = highlightLines(
    lines.map((line, i) => (isMarker[i] ? "" : line)).join("\n"),
    language,
  );
  return html.map((line, i) =>
    isMarker[i] ? escapeHtml(lines[i] ?? "") : line,
  );
}

function letterTone(letter: string | undefined): string {
  if (letter?.startsWith("A")) return "text-accent";
  if (letter?.startsWith("B")) return "text-warning";
  if (letter === "+") return "text-success";
  return "text-muted";
}

export interface OutputHandle {
  scrollToLine: (line: number) => void;
  /** Follows another pane: scrolls without reporting it back. */
  followLine: (line: number) => void;
}

export interface Band {
  start: number;
  count: number;
  tone: string;
  /** Shown in the gutter of every line of the band: where the lines come from. */
  letter?: string;
  /** Lines taken from a side and changed: a pencil next to the letter. */
  edited?: boolean;
}

/** A line taken from a side and changed: the side's line and what changed. */
export interface LineChange {
  source: string;
  /** Ranges (start, end) of the line that are new. */
  added: [number, number][];
  /** Ranges of the source line that are gone. */
  removed: [number, number][];
}

const OVERSCAN = 20;

/**
 * The editable result with line numbers and highlighted bands (chosen and
 * unresolved conflicts), drawn behind a transparent text area that keeps
 * native editing, selection and undo.
 */
export const OutputEditor = forwardRef<
  OutputHandle,
  {
    value: string;
    /** Syntax colours drawn under the text; `null` for plain text. */
    language?: string | null;
    bands: Band[];
    label: string;
    onChange: (value: string) => void;
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
    /** The user scrolled: the line a third of the way down (fractional). */
    onScrollLine?: (line: number) => void;
    /** Changed lines by number: their changes are shown in the line and on hover. */
    changes?: ReadonlyMap<number, LineChange>;
  }
>(function OutputEditor(
  {
    value,
    language = null,
    bands,
    label,
    onChange,
    onKeyDown,
    onScrollLine,
    changes,
  },
  handle,
) {
  const area = useRef<HTMLTextAreaElement>(null);
  const quiet = useRef(false);
  const [scroll, setScroll] = useState({ top: 0, left: 0, height: 400 });
  // A changed line under the pointer: its diff is shown above it.
  const [hover, setHover] = useState<number | null>(null);
  const hovered = hover !== null ? changes?.get(hover) : undefined;
  useImperativeHandle(handle, () => ({
    scrollToLine: (line) => {
      if (area.current) scrollQuietly(area.current, line, LINE_HEIGHT, quiet);
    },
    followLine: (line) => {
      if (area.current) scrollQuietly(area.current, line, LINE_HEIGHT, quiet);
    },
  }));
  const lines = value.split("\n");
  const lineCount = lines.length;
  // Typing goes first: a changed line is plain until its colours are ready.
  const settled = useDeferredValue(value);
  const coloured = useMemo(
    () =>
      language
        ? {
            lines: settled.split("\n"),
            html: highlightWithMarkers(settled, language),
          }
        : null,
    [settled, language],
  );
  const colouredLine = (line: number): string => {
    const text = lines[line] ?? "";
    // Lines after an edit are as far from the end as before it.
    for (const at of [line, line + (coloured?.lines.length ?? 0) - lineCount])
      if (coloured?.lines[at] === text) return coloured.html[at] ?? "";
    return escapeHtml(text);
  };
  const digits = String(lineCount).length;
  const first = Math.max(0, Math.floor(scroll.top / LINE_HEIGHT) - OVERSCAN);
  const last = Math.min(
    lineCount,
    Math.ceil((scroll.top + scroll.height) / LINE_HEIGHT) + OVERSCAN,
  );
  const numbers = [];
  for (let line = first; line < last; line++) {
    const band = bands.find(
      (b) => b.letter && line >= b.start && line < b.start + b.count,
    );
    numbers.push(
      <div
        key={line}
        className="absolute inset-x-0 flex justify-between pl-1.5 pr-3 text-muted"
        style={{ top: line * LINE_HEIGHT - scroll.top }}
      >
        <span
          className={`flex items-center gap-0.5 ${letterTone(band?.letter)}`}
        >
          {band?.letter ?? ""}
          {band?.edited ? <Pencil size={9} aria-hidden /> : null}
        </span>
        <span>{line + 1}</span>
      </div>,
    );
  }
  return (
    <div
      className="flex min-h-0 flex-1 font-mono text-xs"
      style={{ lineHeight: `${String(LINE_HEIGHT)}px` }}
    >
      <div
        aria-hidden
        className="relative shrink-0 select-none overflow-hidden"
        style={{ width: `calc(${String(digits + 4)}ch + 1.25rem)` }}
      >
        {numbers}
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {bands.map((band) => (
            <div
              key={`${String(band.start)}-${band.tone}`}
              className={`absolute inset-x-0 ${band.tone}`}
              style={{
                top: band.start * LINE_HEIGHT - scroll.top,
                height: Math.max(1, band.count) * LINE_HEIGHT,
              }}
            />
          ))}
          {/* The new words of changed lines. */}
          {changes
            ? [...changes].flatMap(([line, change]) =>
                line < first || line >= last
                  ? []
                  : change.added.map(([from, to]) => (
                      <div
                        key={`${String(line)}:${String(from)}`}
                        className="absolute rounded-sm bg-success/35"
                        style={{
                          top: line * LINE_HEIGHT - scroll.top,
                          height: LINE_HEIGHT,
                          left: `calc(0.25rem + ${String(from)}ch - ${String(scroll.left)}px)`,
                          width: `${String(to - from)}ch`,
                        }}
                      />
                    )),
              )
            : null}
        </div>
        {coloured ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 whitespace-pre pl-1 pr-3 text-fg"
          >
            {lines.slice(first, last).map((_, index) => (
              <div
                key={first + index}
                className="absolute"
                style={{
                  top: (first + index) * LINE_HEIGHT - scroll.top,
                  left: `calc(0.25rem - ${String(scroll.left)}px)`,
                  height: LINE_HEIGHT,
                }}
                // From highlightLines or escapeHtml, which escape all text.
                dangerouslySetInnerHTML={{ __html: colouredLine(first + index) }}
              />
            ))}
          </div>
        ) : null}
        <textarea
          ref={area}
          aria-label={label}
          spellCheck={false}
          wrap="off"
          className={`absolute inset-0 resize-none bg-transparent pl-1 pr-3 outline-none ${coloured ? "text-transparent caret-fg selection:bg-accent/30 selection:text-transparent" : "text-fg"}`}
          style={{ lineHeight: `${String(LINE_HEIGHT)}px` }}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          onKeyDown={onKeyDown}
          onMouseMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const line = Math.floor(
              (event.clientY - box.top + event.currentTarget.scrollTop) /
                LINE_HEIGHT,
            );
            setHover(changes?.has(line) ? line : null);
          }}
          onMouseLeave={() => {
            setHover(null);
          }}
          onScroll={(event) => {
            const element = event.currentTarget;
            const moved = element.scrollTop !== scroll.top;
            if (quiet.current) quiet.current = false;
            else if (moved) onScrollLine?.(anchorLine(element, LINE_HEIGHT));
            setScroll({
              top: element.scrollTop,
              left: element.scrollLeft,
              height: element.clientHeight,
            });
          }}
        />
        {hovered && hover !== null ? (
          <LineDiff
            change={hovered}
            line={value.split("\n")[hover] ?? ""}
            top={hover * LINE_HEIGHT - scroll.top}
          />
        ) : null}
      </div>
    </div>
  );
});

/** Pieces of a text, with the given ranges marked. */
function marked(text: string, ranges: [number, number][], tone: string) {
  const pieces = [];
  let at = 0;
  for (const [from, to] of ranges) {
    if (from > at) pieces.push(<span key={`t${String(at)}`}>{text.slice(at, from)}</span>);
    pieces.push(
      <span key={`m${String(from)}`} className={`rounded-sm ${tone}`}>
        {text.slice(from, to)}
      </span>,
    );
    at = to;
  }
  if (at < text.length) pieces.push(<span key={`t${String(at)}`}>{text.slice(at)}</span>);
  return pieces;
}

/** What a changed line was and what it is now, shown above it. */
function LineDiff({
  change,
  line,
  top,
}: {
  change: LineChange;
  line: string;
  top: number;
}) {
  const below = top < 2 * LINE_HEIGHT + 8;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute left-2 right-2 z-10 overflow-hidden rounded border border-subtle bg-raised px-2 py-1 shadow-lg"
      style={
        below
          ? { top: top + LINE_HEIGHT + 4 }
          : { top: top - 4, transform: "translateY(-100%)" }
      }
    >
      <div className="flex whitespace-pre">
        <span className="w-4 shrink-0 text-danger">−</span>
        <span className="text-muted">
          {marked(change.source, change.removed, "bg-danger/35 text-fg")}
        </span>
      </div>
      <div className="flex whitespace-pre">
        <span className="w-4 shrink-0 text-success">+</span>
        <span className="text-fg">
          {marked(line, change.added, "bg-success/35")}
        </span>
      </div>
    </div>
  );
}
