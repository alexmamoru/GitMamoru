import {
  type KeyboardEvent,
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import { LINE_HEIGHT } from "./CodePane";

export interface OutputHandle {
  scrollToLine: (line: number) => void;
}

export interface Band {
  start: number;
  count: number;
  tone: string;
  /** Shown in the gutter of every line of the band: where the lines come from. */
  letter?: string;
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
    bands: Band[];
    label: string;
    onChange: (value: string) => void;
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  }
>(function OutputEditor({ value, bands, label, onChange, onKeyDown }, handle) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [scroll, setScroll] = useState({ top: 0, left: 0, height: 400 });
  useImperativeHandle(handle, () => ({
    scrollToLine: (line) => {
      const element = area.current;
      if (element)
        element.scrollTop = Math.max(
          0,
          line * LINE_HEIGHT - element.clientHeight / 3,
        );
    },
  }));
  const lineCount = value.split("\n").length;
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
        <span className={band?.letter === "A" ? "text-accent" : "text-warning"}>
          {band?.letter ?? ""}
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
        </div>
        <textarea
          ref={area}
          aria-label={label}
          spellCheck={false}
          wrap="off"
          className="absolute inset-0 resize-none bg-transparent pl-1 pr-3 text-fg outline-none"
          style={{ lineHeight: `${String(LINE_HEIGHT)}px` }}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          onKeyDown={onKeyDown}
          onScroll={(event) => {
            const element = event.currentTarget;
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
