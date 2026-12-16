import {
  type ReactNode,
  forwardRef,
  useEffect,
  useImperativeHandle,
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
}

export interface CodePaneHandle {
  scrollToLine: (line: number) => void;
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
  }
>(function CodePane({ lines, html, marks }, handle) {
  const ref = useRef<HTMLDivElement>(null);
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
      const element = ref.current;
      if (element)
        element.scrollTop = Math.max(
          0,
          line * LINE_HEIGHT - element.clientHeight / 3,
        );
    },
  }));
  const first = Math.max(0, Math.floor(scrollTop / LINE_HEIGHT) - OVERSCAN);
  const last = Math.min(
    lines.length,
    Math.ceil((scrollTop + height) / LINE_HEIGHT) + OVERSCAN,
  );
  const markAt = (line: number) =>
    marks.find((m) => line >= m.start && line < m.start + Math.max(1, m.count));
  const digits = String(lines.length).length;
  const rows: ReactNode[] = [];
  for (let line = first; line < last; line++) {
    const mark = markAt(line);
    const coloured = html?.[line];
    rows.push(
      <div
        key={line}
        onClick={
          mark?.onClick
            ? (event) => {
                // The check box handles its own clicks.
                if ((event.target as HTMLElement).closest("input")) return;
                mark.onClick?.();
              }
            : undefined
        }
        className={`absolute inset-x-0 flex whitespace-pre font-mono text-xs ${mark?.tone ?? ""} ${mark?.onClick ? "cursor-pointer hover:brightness-125" : ""}`}
        style={{
          top: line * LINE_HEIGHT,
          height: LINE_HEIGHT,
          lineHeight: `${String(LINE_HEIGHT)}px`,
        }}
      >
        <span className="flex w-9 shrink-0 items-center pl-1">
          {mark && mark.start === line ? mark.gutter : null}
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
    <div
      ref={ref}
      className="relative min-h-0 flex-1 select-text overflow-auto"
      onScroll={(event) => {
        setScrollTop(event.currentTarget.scrollTop);
      }}
    >
      <div
        className="relative min-w-max"
        style={{ height: lines.length * LINE_HEIGHT }}
      >
        {rows}
      </div>
    </div>
  );
});
