import { Check, Plus } from "lucide-react";

import { anchorLine, scrollQuietly } from "./align";
import {
  type ReactNode,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

/** Height of one line in the conflict editor, in pixels. */
export const LINE_HEIGHT = 18;
const OVERSCAN = 20;

export interface Marked {
  start: number;
  count: number;
  /** Background of the lines. */
  tone: string;
  /** Shown in the gutter of the first line, e.g. a check box. */
  gutter?: ReactNode;
  /** Clicking any line of the mark, e.g. to choose this side of a conflict. */
  onClick?: () => void;
  /** Takes or drops one line of the mark (its offset in the mark), shown on hover. */
  onLine?: (line: number) => void;
  /** Whether a line of the mark is taken. */
  taken?: (line: number) => boolean;
  lineLabels?: { take: string; drop: string };
  /** Colour of the line drawn where the mark is empty. */
  edge?: string;
  /**
   * Buttons at the right edge of the pane, on the mark's first line, as in
   * PhpStorm's merge view; they stay in view when scrolled sideways.
   */
  actions?: ReactNode;
}

export interface CodePaneHandle {
  scrollToLine: (line: number) => void;
  /** Follows another pane: scrolls without reporting it back. */
  followLine: (line: number) => void;
  /** Where the pane is scrolled now, in pixels. */
  top: () => number;
}

/**
 * A read-only file with line numbers, drawing only the lines in view, so
 * files of tens of thousands of lines scroll smoothly.
 */
export const CodePane = forwardRef<
  CodePaneHandle,
  {
    lines: string[];
    /** The lines as highlighted HTML (escaped text and highlight.js spans). */
    html?: string[];
    marks: Marked[];
    /** The user scrolled: the line a third of the way down (fractional). */
    onScrollLine?: (line: number) => void;
    /** Any scroll, the user's or a following one: the new top, in pixels. */
    onViewport?: (top: number) => void;
  }
>(function CodePane({ lines, html, marks, onScrollLine, onViewport }, handle) {
  const ref = useRef<HTMLDivElement>(null);
  const quiet = useRef(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(400);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setHeight(element.clientHeight || 400);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  useImperativeHandle(handle, () => ({
    scrollToLine: (line) => {
      if (ref.current) scrollQuietly(ref.current, line, LINE_HEIGHT, quiet);
    },
    followLine: (line) => {
      if (ref.current) scrollQuietly(ref.current, line, LINE_HEIGHT, quiet);
    },
    top: () => ref.current?.scrollTop ?? 0,
  }));
  const first = Math.max(0, Math.floor(scrollTop / LINE_HEIGHT) - OVERSCAN);
  const last = Math.min(
    lines.length,
    Math.ceil((scrollTop + height) / LINE_HEIGHT) + OVERSCAN,
  );
  const markAt = (line: number) =>
    marks.find((m) => m.count > 0 && line >= m.start && line < m.start + m.count);
  /** Where a side's part is empty (removed there): a line, as in PhpStorm. */
  const gapAt = (line: number) =>
    marks.find((m) => m.count === 0 && m.start === line);
  const digits = String(lines.length).length;
  const longest = useMemo(
    () => lines.reduce((most, line) => Math.max(most, line.length), 0),
    [lines],
  );
  /** "Take this line" (or drop it when taken), as in the reference. */
  const lineButton = (mark: Marked, offset: number) => {
    const taken = mark.taken?.(offset) ?? false;
    const label = taken ? mark.lineLabels?.drop : mark.lineLabels?.take;
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        className={`flex size-4 items-center justify-center rounded-full ${taken ? "bg-success text-white" : "invisible border border-success text-success group-hover:visible hover:bg-success hover:text-white"}`}
        onClick={(event) => {
          event.stopPropagation();
          mark.onLine?.(offset);
        }}
      >
        {taken ? <Check size={10} /> : <Plus size={10} />}
      </button>
    );
  };
  const rows: ReactNode[] = [];
  for (let line = first; line < last; line++) {
    const mark = markAt(line);
    const gap = mark ? undefined : gapAt(line);
    const coloured = html?.[line];
    rows.push(
      <div
        key={line}
        onClick={
          mark?.onClick
            ? (event) => {
                // The check box handles its own clicks.
                if ((event.target as HTMLElement).closest("input, button"))
                  return;
                mark.onClick?.();
              }
            : undefined
        }
        className={`group absolute inset-x-0 flex whitespace-pre font-mono text-xs ${mark?.tone ?? ""} ${mark?.onClick ? "cursor-pointer hover:brightness-125" : ""}`}
        style={{
          top: line * LINE_HEIGHT,
          height: LINE_HEIGHT,
          lineHeight: `${String(LINE_HEIGHT)}px`,
        }}
      >
        {gap ? (
          <span
            aria-hidden
            className={`pointer-events-none absolute inset-x-0 top-0 h-0.5 ${gap.edge ?? "bg-[#9b4dca]"}`}
          />
        ) : null}
        <span className="flex w-9 shrink-0 items-center pl-1">
          {mark && mark.start === line ? mark.gutter : null}
          {gap ? gap.gutter : null}
        </span>
        <span className="flex w-5 shrink-0 items-center justify-center">
          {mark?.onLine && line - mark.start < mark.count
            ? lineButton(mark, line - mark.start)
            : null}
        </span>
        <span
          className="shrink-0 select-none pr-3 text-right text-muted"
          style={{ width: `${String(digits + 2)}ch` }}
        >
          {line + 1}
        </span>
        {coloured !== undefined ? (
          <span
            className="pr-4 text-fg"
            // From highlightLines, which escapes all text.
            dangerouslySetInnerHTML={{ __html: coloured }}
          />
        ) : (
          <span className="pr-4 text-fg">{lines[line]}</span>
        )}
      </div>,
    );
  }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div
      ref={ref}
      className="relative min-h-0 flex-1 select-text overflow-auto"
      onScroll={(event) => {
        const element = event.currentTarget;
        const moved = element.scrollTop !== scrollTop;
        setScrollTop(element.scrollTop);
        if (quiet.current) quiet.current = false;
        else if (moved) onScrollLine?.(anchorLine(element, LINE_HEIGHT));
        // After the other panes followed, so all positions are of one moment.
        onViewport?.(element.scrollTop);
      }}
    >
      <div
        className="relative min-w-full"
        style={{
          height: lines.length * LINE_HEIGHT,
          // As wide as the longest line (with the gutter), so highlights
          // reach the end of long lines when scrolled sideways.
          width: `calc(${String(longest + digits + 2)}ch + 4.5rem)`,
        }}
      >
        {rows}
      </div>
    </div>
      {/* The marks' buttons, over the visible part of the pane. */}
      <div
        aria-hidden={false}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {marks.map((mark) =>
          mark.actions &&
          mark.start * LINE_HEIGHT >= scrollTop - LINE_HEIGHT &&
          mark.start * LINE_HEIGHT <= scrollTop + height ? (
            <div
              key={mark.start}
              className="pointer-events-auto absolute right-3 flex gap-0.5"
              style={{ top: mark.start * LINE_HEIGHT - scrollTop + 1 }}
            >
              {mark.actions}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
});
