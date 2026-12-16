import {
  type KeyboardEvent,
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { highlightLines } from "../diff/highlight";
import { anchorLine, scrollQuietly } from "./align";
import { LINE_HEIGHT } from "./CodePane";
import { stripes } from "./OriginBands";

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
  /** A colour for diagonal stripes: lines taken from a side and changed. */
  pattern?: string;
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
  }
>(function OutputEditor(
  { value, language = null, bands, label, onChange, onKeyDown, onScrollLine },
  handle,
) {
  const area = useRef<HTMLTextAreaElement>(null);
  const quiet = useRef(false);
  const [scroll, setScroll] = useState({ top: 0, left: 0, height: 400 });
  useImperativeHandle(handle, () => ({
    scrollToLine: (line) => {
      if (area.current) scrollQuietly(area.current, line, LINE_HEIGHT, quiet);
    },
    followLine: (line) => {
      if (area.current) scrollQuietly(area.current, line, LINE_HEIGHT, quiet);
    },
  }));
  const lineCount = value.split("\n").length;
  const coloured = useMemo(
    () => (language ? highlightLines(value, language) : null),
    [value, language],
  );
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
        <span className={letterTone(band?.letter)}>{band?.letter ?? ""}</span>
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
                backgroundImage: band.pattern
                  ? stripes(band.pattern)
                  : undefined,
              }}
            />
          ))}
        </div>
        {coloured ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 whitespace-pre pl-1 pr-3 text-fg"
          >
            {coloured.slice(first, last).map((html, index) => (
              <div
                key={first + index}
                className="absolute"
                style={{
                  top: (first + index) * LINE_HEIGHT - scroll.top,
                  left: `calc(0.25rem - ${String(scroll.left)}px)`,
                  height: LINE_HEIGHT,
                }}
                // From highlightLines, which escapes all text.
                dangerouslySetInnerHTML={{ __html: html }}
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
      </div>
    </div>
  );
});
