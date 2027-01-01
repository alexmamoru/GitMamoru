import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns2,
  Rows2,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { staging } from "../../app/stagingActions";
import { Button } from "../../components/ui/Button";
import { ContextMenu } from "../../components/ui/ContextMenu";
import { IconButton } from "../../components/ui/IconButton";
import { ipc, toAppError } from "../../services/ipc";
import { type DiffTarget, useDiff, movedFrom } from "../../stores/diff";
import { openFileView, showInGraph } from "../../stores/fileView";
import { useEditor } from "../../stores/editor";
import { reportError } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import type { AppError } from "../../types/generated/AppError";
import type { BlameCommit } from "../../types/generated/BlameCommit";
import type { DiffLine } from "../../types/generated/DiffLine";
import type { DiffRequest } from "../../types/generated/DiffRequest";
import type { FileDiff } from "../../types/generated/FileDiff";
import type { HunkSelection } from "../../types/generated/HunkSelection";
import type { ImageData } from "../../types/generated/ImageData";
import { shortOid } from "../../utils/git";
import { splitPath } from "../../utils/paths";
import { FindBar, FindButton } from "../find/FindBar";
import type { FindLine } from "../find/matches";
import { inlineOffset, revealInline } from "../find/reveal";
import { type Marker, useFind } from "../find/useFind";
import { formatDate, formatDateTime } from "../../utils/time";
import {
  type Annotations,
  authorTint,
  commitOf,
  shortAuthor,
} from "./annotations";
import { escapeHtml, highlightLine, languageFor } from "./highlight";
import {
  type Row,
  type Side,
  changeRows,
  changedRow,
  hunkRows,
  lineKey,
  partners,
  splitRows,
  unifiedRows,
  widestLine,
} from "./rows";
import { useAnnotations } from "./useAnnotations";
import { versions } from "./versions";
import { type Range, wordDiff } from "./wordDiff";
import { errorText } from "../../i18n/errorText";

const ROW_HEIGHT = 20;
const OVERSCAN = 30;
const CONTEXT = 3;
const FULL_CONTEXT = 1_000_000;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i;
/**
 * Pictures that are never read as text: shown as images even when the
 * repository's attributes make Git diff them as text. SVG is text and keeps
 * its text diff then.
 */
const RASTER_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp|ico)$/i;
/** SVG diffed as text can be switched to a preview of the picture. */
const SVG_EXTENSION = /\.svg$/i;

const LINE_BG: Record<DiffLine["kind"], string> = {
  added: "bg-[var(--diff-added)]",
  removed: "bg-[var(--diff-removed)]",
  context: "",
};

/** HTML of a line: syntax colours, or word-level marks when it has a changed partner. */
function lineHtml(
  line: DiffLine,
  partner: DiffLine | undefined,
  language: string | null,
  words: boolean,
): string {
  if (words && partner && line.kind !== "context") {
    const marks =
      line.kind === "removed"
        ? wordDiff(line.text, partner.text)?.before
        : wordDiff(partner.text, line.text)?.after;
    if (marks)
      return markRanges(
        line.text,
        marks,
        line.kind === "added" ? "--diff-added-word" : "--diff-removed-word",
      );
  }
  return highlightLine(line.text, language);
}

function markRanges(text: string, ranges: Range[], variable: string): string {
  let html = "";
  let position = 0;
  for (const range of ranges) {
    html += escapeHtml(text.slice(position, range.start));
    html += `<span style="background:var(${variable});border-radius:2px">${escapeHtml(text.slice(range.start, range.end))}</span>`;
    position = range.end;
  }
  return html + escapeHtml(text.slice(position));
}

interface Rendering {
  language: string | null;
  words: boolean;
  partnerOf: Map<string, DiffLine>;
  selected: ReadonlySet<string>;
  selectable: boolean;
  onToggle: (key: string, range: boolean) => void;
  /** Marks what is searched for in the line. */
  mark: Marker | null;
  /** Side by side: how far both halves' code is scrolled sideways, in pixels. */
  shift: number;
  /** The column with the author of each line: off, still loading, or known. */
  annotations: Annotations | "loading" | null;
  onAnnotation: (commit: BlameCommit, x: number, y: number) => void;
  /** The menu of an annotation is open. */
  annotationMenu: boolean;
}

/**
 * The code of the selected lines, one line each, without line numbers or
 * signs; side by side, only the column where the selection starts. `null`
 * when the selection is within one line (the browser copies that well).
 */
function selectedCode(container: HTMLElement): string | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const spans = [
    ...container.querySelectorAll<HTMLElement>("[data-code]"),
  ].filter((span) => range.intersectsNode(span));
  const first = spans.find(
    (span) =>
      span.contains(range.startContainer) ||
      range.startContainer.contains(span),
  );
  const column = (first ?? spans[0])?.dataset.code;
  const lines = spans.filter((span) => span.dataset.code === column);
  if (lines.length < 2) return null;
  return lines
    .map((span) => {
      const part = document.createRange();
      part.selectNodeContents(span);
      if (span.contains(range.startContainer))
        part.setStart(range.startContainer, range.startOffset);
      if (span.contains(range.endContainer))
        part.setEnd(range.endContainer, range.endOffset);
      return part.toString();
    })
    .join("\n");
}

function Gutter({
  side,
  rendering,
}: {
  side: Side | null;
  rendering: Rendering;
}) {
  const { t } = useTranslation();
  if (!side) return null;
  const change = side.line.kind !== "context";
  const key = lineKey(side.ref);
  const selected = rendering.selected.has(key);
  if (!change || !rendering.selectable)
    // As wide as the box with its margins, so code lines up with changed lines.
    return <span className="mx-0.5 w-3 shrink-0" />;
  return (
    <button
      type="button"
      aria-pressed={selected}
      title={t("diff.selectLine")}
      className={`mx-0.5 flex size-3 shrink-0 items-center justify-center rounded-sm border text-[9px] leading-none ${selected ? "border-accent bg-accent text-accent-contrast" : "border-muted/40 text-transparent hover:border-accent"}`}
      onClick={(event) => {
        rendering.onToggle(key, event.shiftKey);
      }}
    >
      {selected ? "✓" : ""}
    </button>
  );
}

/** Which column a line's code is in, for copying a selection (see onCopy). */
type CodeColumn = "one" | "left" | "right";

/** An unchanged line is in both columns but found once. */
const findColumn = (line: DiffLine, column: CodeColumn): CodeColumn =>
  line.kind === "context" && column === "right" ? "left" : column;

/** The lines of the diff as they are shown, for the search. */
function findLines(rows: readonly Row[]): FindLine[] {
  return rows.flatMap((row, index) => {
    if (row.type === "line")
      return [{ row: index, column: "one", text: row.side.line.text }];
    if (row.type !== "pair") return [];
    const { left, right } = row;
    const lines: FindLine[] = [];
    if (left) lines.push({ row: index, column: "left", text: left.line.text });
    if (right && right.line.kind !== "context")
      lines.push({ row: index, column: "right", text: right.line.text });
    return lines;
  });
}

function Code({
  side,
  index,
  rendering,
  column = "one",
}: {
  side: Side;
  /** Its row, for the search. */
  index: number;
  rendering: Rendering;
  column?: CodeColumn;
}) {
  const { line } = side;
  const plain = lineHtml(
    line,
    rendering.partnerOf.get(lineKey(side.ref)),
    rendering.language,
    rendering.words,
  );
  const html = rendering.mark
    ? rendering.mark(index, findColumn(line, column), plain)
    : plain;
  const sign =
    line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " ";
  return (
    <>
      <span className="w-4 shrink-0 select-none text-center text-muted">
        {sign}
      </span>
      <span className="min-w-0 flex-1 overflow-hidden">
        <span
          data-code={column}
          className="block select-text whitespace-pre"
          style={
            rendering.shift
              ? { transform: `translateX(${String(-rendering.shift)}px)` }
              : undefined
          }
          // The HTML comes from highlightLine/markRanges, which escape all text.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </span>
      {line.noNewline ? (
        <span className="shrink-0 px-1 text-[10px] text-muted">⏎̸</span>
      ) : null}
    </>
  );
}

const LineNumber = ({ value }: { value: number | null }) => (
  <span className="w-11 shrink-0 select-none pr-2 text-right text-muted">
    {value ?? ""}
  </span>
);

/** Date and author of a line's last change; opens a menu for its commit. */
function Annotation({
  line,
  rendering,
}: {
  line: DiffLine;
  rendering: Rendering;
}) {
  const { t, i18n } = useTranslation();
  const { annotations, onAnnotation } = rendering;
  if (!annotations) return null;
  const box =
    "flex h-full w-36 shrink-0 select-none items-center border-r border-subtle bg-surface px-1.5 font-sans text-[11px] tabular-nums";
  const commit =
    annotations === "loading" ? undefined : commitOf(annotations, line);
  if (!commit)
    return (
      <span
        className={box}
        title={commit === null ? t("fileView.notCommitted") : undefined}
      />
    );
  const tint = authorTint(commit);
  return (
    <button
      type="button"
      aria-haspopup="menu"
      className={`${box} gap-1.5 text-left text-fg/80 hover:text-fg`}
      // Over the solid background, so the colour of the change stays out.
      style={{ backgroundImage: `linear-gradient(${tint}, ${tint})` }}
      // A tooltip showing up late would cover the open menu and take its click.
      title={
        rendering.annotationMenu
          ? undefined
          : `${commit.summary}\n${commit.author} <${commit.email}>\n${formatDateTime(commit.time, i18n.language)}\n${commit.oid}`
      }
      onClick={(event) => {
        // From the keyboard there is no pointer to open the menu at.
        const { left, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.detail === 0) onAnnotation(commit, left, bottom);
        else onAnnotation(commit, event.clientX, event.clientY);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onAnnotation(commit, event.clientX, event.clientY);
      }}
    >
      <span className="shrink-0">{formatDate(commit.time, i18n.language)}</span>
      <span className="min-w-0 truncate">{shortAuthor(commit.author)}</span>
    </button>
  );
}

interface RowViewProps {
  row: Row;
  index: number;
  split: boolean;
  rendering: Rendering;
  hunkAction: ((hunk: number) => void) | null;
  hunkLabel: string;
  onShowAll: () => void;
}

const RowView = memo(function RowView({
  row,
  index,
  split,
  rendering,
  hunkAction,
  hunkLabel,
  onShowAll,
}: RowViewProps) {
  const { t } = useTranslation();
  const style = { top: index * ROW_HEIGHT, height: ROW_HEIGHT };
  if (row.type === "hunk") {
    return (
      <div
        className="absolute inset-x-0 flex items-center gap-2 bg-raised px-2 text-muted"
        style={style}
      >
        {row.gap > 0 ? (
          <button
            type="button"
            className="shrink-0 text-accent hover:underline"
            onClick={onShowAll}
          >
            {t("diff.hidden", { count: row.gap })}
          </button>
        ) : null}
        {/* Not stretched: the row is as wide as the longest line, and the
            hunk button must stay in view without scrolling sideways. */}
        <span className="min-w-0 truncate">{row.header}</span>
        {hunkAction ? (
          <Button
            className="h-4 shrink-0 px-1.5 text-[11px]"
            onClick={() => {
              hunkAction(row.hunk);
            }}
          >
            {hunkLabel}
          </Button>
        ) : null}
      </div>
    );
  }
  if (row.type === "line") {
    const { line } = row.side;
    return (
      <div
        className={`absolute inset-x-0 flex items-center ${LINE_BG[line.kind]}`}
        style={style}
      >
        <Annotation line={line} rendering={rendering} />
        <Gutter side={row.side} rendering={rendering} />
        <LineNumber value={line.old} />
        <LineNumber value={line.new} />
        <Code side={row.side} index={index} rendering={rendering} />
      </div>
    );
  }
  const half = (side: Side | null, column: CodeColumn) =>
    side ? (
      <div
        className={`flex min-w-0 flex-1 items-center ${LINE_BG[side.line.kind]}`}
      >
        <Annotation line={side.line} rendering={rendering} />
        <Gutter side={side} rendering={rendering} />
        <LineNumber value={column === "right" ? side.line.new : side.line.old} />
        <Code
          side={side}
          index={index}
          rendering={rendering}
          column={column}
        />
      </div>
    ) : (
      <div className="min-w-0 flex-1 bg-surface/50" />
    );
  return (
    <div className="absolute inset-x-0 flex items-stretch" style={style}>
      {half(row.left, "left")}
      <div className="w-px shrink-0 bg-subtle" />
      {half(
        split && row.right === row.left && row.left?.line.kind === "context"
          ? { ...row.left }
          : row.right,
        "right",
      )}
    </div>
  );
});

function ImageCompare({ path, target }: { path: string; target: DiffTarget }) {
  const { t } = useTranslation();
  const [images, setImages] = useState<
    [ImageData | null, ImageData | null] | null
  >(null);
  const [error, setError] = useState<AppError | null>(null);
  useEffect(() => {
    let cancelled = false;
    const [before, after, beforeFile] = versions(target);
    Promise.all([
      ipc.fileImage(path, beforeFile, before),
      ipc.fileImage(path, target.file, after),
    ]).then(
      (loaded) => {
        if (!cancelled) setImages(loaded);
      },
      (thrown: unknown) => {
        if (!cancelled) setError(toAppError(thrown));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [path, target]);
  if (error)
    return (
      <p className="p-6 text-danger">
        {errorText(error)}
      </p>
    );
  if (!images) return <p className="p-6 text-muted">{t("common.loading")}</p>;
  const panel = (image: ImageData | null, label: string) => (
    <figure className="flex min-w-0 flex-1 flex-col items-center gap-2 p-4">
      <figcaption className="text-xs text-muted">
        {label}
        {image
          ? ` · ${image.size < 1024 ? `${String(image.size)} B` : `${String(Math.round(image.size / 1024))} KiB`}`
          : ""}
      </figcaption>
      {image ? (
        <img
          src={image.url}
          alt={label}
          className="max-h-[70vh] max-w-full border border-subtle bg-[repeating-conic-gradient(#8884_0_25%,transparent_0_50%)] bg-[length:16px_16px] object-contain"
        />
      ) : (
        <p className="text-muted">{t("diff.noImage")}</p>
      )}
    </figure>
  );
  return (
    <div className="flex h-full overflow-auto">
      {panel(images[0], t("diff.before"))}
      <div className="w-px bg-subtle" />
      {panel(images[1], t("diff.after"))}
    </div>
  );
}

/** Diff of one file in the centre of a repository tab (DIFF-1..11, STAGE-6..7). */
export function DiffView({
  path,
  target,
  embedded = false,
}: {
  path: string;
  target: DiffTarget;
  /** Inside another view (file history): no close button, no other files. */
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const close = useDiff((state) => state.close);
  const openDiff = useDiff((state) => state.open);
  const snapshot = useRepoState((state) => state.repos[path]?.snapshot);
  const diffLayout = useSettings((state) => state.diffLayout);
  const diffIgnoreWhitespace = useSettings((state) => state.diffIgnoreWhitespace);
  const diffWordDiff = useSettings((state) => state.diffWordDiff);
  const diffSyntax = useSettings((state) => state.diffSyntax);
  const diffAnnotate = useSettings((state) => state.diffAnnotate);
  const update = useSettings((state) => state.update);
  const [fullContext, setFullContext] = useState(false);
  const showAll = useCallback(() => {
    setFullContext(true);
  }, []);
  // SVG shown as a picture instead of its text diff; kept from file to file.
  const [svgPreview, setSvgPreview] = useState(false);
  const [force, setForce] = useState(false);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const anchor = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // The row the last jump to a change went to, and where the view was then.
  const lastJump = useRef<{
    rows: readonly Row[];
    row: number;
    top: number;
  } | null>(null);
  // Rows of the change the last jump went to, marked for a moment: near the
  // end of a file the view cannot scroll to it, and the mark shows where it is.
  const [jumpMark, setJumpMark] = useState<{
    rows: readonly Row[];
    start: number;
    end: number;
    count: number;
  } | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(600);

  const staged = target.source.kind === "staged";
  const workingEntry =
    staged || target.source.kind === "unstaged"
      ? snapshot?.changes?.entries.find((e) => e.path === target.file)
      : undefined;
  /** The former name of a file moved by this uncommitted change. */
  const oldPath = workingEntry
    ? movedFrom(workingEntry, staged ? "staged" : "unstaged")
    : null;
  const filePaths = oldPath === null ? [target.file] : [target.file, oldPath];
  const request: DiffRequest = useMemo(
    () => ({
      path: target.file,
      ...(oldPath === null ? {} : { oldPath }),
      source: target.source,
      context: fullContext ? FULL_CONTEXT : CONTEXT,
      ignoreWhitespace: diffIgnoreWhitespace,
      force,
    }),
    [target, oldPath, fullContext, diffIgnoreWhitespace, force],
  );

  // Reload when the request changes and after every refresh of the repository.
  useEffect(() => {
    let cancelled = false;
    ipc.diffFile(path, request).then(
      (loaded) => {
        if (cancelled) return;
        setError(null);
        // A refresh that finds the same diff keeps the view and the selection.
        setDiff((current) => {
          if (
            current?.fingerprint === loaded.fingerprint &&
            current.path === loaded.path &&
            current.oldPath === loaded.oldPath
          )
            return current;
          setSelected((selection) =>
            selection.size > 0 ? new Set() : selection,
          );
          return loaded;
        });
      },
      (thrown: unknown) => {
        if (!cancelled) setError(toAppError(thrown));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [path, request, snapshot]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setViewport(element.clientHeight);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [diff]);

  const annotated = useAnnotations(path, target, diff, diffAnnotate);
  // The column is there while loading, so the code does not jump sideways.
  const annotations =
    diffAnnotate && annotated.possible && !annotated.failed
      ? (annotated.annotations ?? "loading")
      : null;
  const [annotationMenu, setAnnotationMenu] = useState<{
    x: number;
    y: number;
    commit: BlameCommit;
  } | null>(null);
  const onAnnotation = useCallback(
    (commit: BlameCommit, x: number, y: number) => {
      setAnnotationMenu({ x, y, commit });
    },
    [],
  );

  const split = diffLayout === "split";
  const rows = useMemo(
    () => (diff ? (split ? splitRows(diff) : unifiedRows(diff)) : []),
    [diff, split],
  );
  const partnerOf = useMemo(
    () => (diff ? partners(diff) : new Map<string, DiffLine>()),
    [diff],
  );
  const jumps = useMemo(
    () => (fullContext ? changeRows(rows) : hunkRows(rows)),
    [fullContext, rows],
  );
  const widest = useMemo(() => (diff ? widestLine(diff) : 0), [diff]);
  // Unified: wide enough for the longest line, so long lines scroll sideways
  // instead of being cut (the extra room is the selection box, line numbers,
  // sign and annotation). Side by side: both halves stay in view and their code scrolls
  // sideways together, by the bar under them.
  const contentWidth = split
    ? "100%"
    : `max(100%, calc(${String(widest)}ch + ${annotations ? "19rem" : "10rem"}))`;
  const [shift, setShift] = useState(0);
  const sideBar = useRef<HTMLDivElement>(null);
  const selectable =
    Boolean(diff?.partial) &&
    target.source.kind !== "commit" &&
    !diffIgnoreWhitespace;
  const changeKeys = useMemo(
    () =>
      rows.flatMap((row) => {
        const sides =
          row.type === "line"
            ? [row.side]
            : row.type === "pair"
              ? [row.left, row.right]
              : [];
        return sides.flatMap((side) =>
          side && side.line.kind !== "context" ? [lineKey(side.ref)] : [],
        );
      }),
    [rows],
  );

  const onToggle = useCallback(
    (key: string, range: boolean) => {
      setSelected((current) => {
        const next = new Set(current);
        if (range && anchor.current) {
          const from = changeKeys.indexOf(anchor.current);
          const to = changeKeys.indexOf(key);
          const [a, b] = from < to ? [from, to] : [to, from];
          changeKeys.slice(a, b + 1).forEach((k) => next.add(k));
        } else if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
        }
        anchor.current = key;
        return next;
      });
    },
    [changeKeys],
  );

  const root = useRef<HTMLDivElement>(null);
  const { find, mark, input } = useFind({
    lines: useCallback(() => findLines(rows), [rows]),
    topRow: () => Math.floor(scrollTop / ROW_HEIGHT),
    reveal: (row) => {
      const element = scrollRef.current;
      if (!element) return;
      const top = row * ROW_HEIGHT;
      if (
        top < element.scrollTop ||
        top + ROW_HEIGHT > element.scrollTop + element.clientHeight
      )
        element.scrollTop = Math.max(0, top - element.clientHeight / 3);
    },
    revealSideways: (found) => {
      if (!split) {
        revealInline(found, scrollRef.current);
        return;
      }
      // Both halves move with the bar under them.
      const half = found.closest("[data-code]")?.parentElement;
      const bar = sideBar.current;
      if (!half || !bar) return;
      bar.scrollLeft += inlineOffset(found, half);
    },
    container: root,
  });

  const rendering: Rendering = useMemo(
    () => ({
      language: diffSyntax ? languageFor(target.file) : null,
      words: diffWordDiff,
      partnerOf,
      selected,
      selectable,
      onToggle,
      mark,
      shift: split ? shift : 0,
      annotations,
      onAnnotation,
      annotationMenu: annotationMenu !== null,
    }),
    [
      annotations,
      onAnnotation,
      annotationMenu,
      mark,
      split,
      shift,
      diffSyntax,
      target.file,
      diffWordDiff,
      partnerOf,
      selected,
      selectable,
      onToggle,
    ],
  );

  const apply = (selection: HunkSelection[]) => {
    if (!diff) return;
    setBusy(true);
    ipc
      .diffApply(path, request, diff.fingerprint, selection)
      .catch((thrown: unknown) => {
        reportError(toAppError(thrown), t("diff.applyFailed"));
      })
      .finally(() => {
        setBusy(false);
        setSelected(new Set());
        void useRepoState.getState().refresh(path);
      });
  };

  const applySelectedLines = () => {
    const byHunk = new Map<number, number[]>();
    for (const key of selected) {
      const [hunk = 0, line = 0] = key.split(":").map(Number);
      byHunk.set(hunk, [...(byHunk.get(hunk) ?? []), line]);
    }
    apply([...byHunk].map(([hunk, lines]) => ({ hunk, lines })));
  };

  const verb = staged ? "unstage" : "stage";
  const hunkAction =
    selectable && !busy
      ? (hunk: number) => {
          apply([{ hunk, lines: null }]);
        }
      : null;

  const scrollToRow = (index: number) => {
    const element = scrollRef.current;
    if (element)
      element.scrollTop = Math.max(0, index * ROW_HEIGHT - ROW_HEIGHT);
  };
  // Changes-only: the hunks; whole file: each block of changed lines.
  const jumpHunk = (forward: boolean) => {
    const element = scrollRef.current;
    if (!element) return;
    // Where the last jump went while the view has not moved since: near the
    // end the view cannot scroll that far, and the next jump goes on from
    // there. Otherwise the row a jump puts second from the top.
    const last = lastJump.current;
    const row =
      last?.rows === rows && last.top === element.scrollTop
        ? last.row
        : Math.floor(element.scrollTop / ROW_HEIGHT) + 1;
    const next = forward
      ? jumps.find((i) => i > row)
      : [...jumps].reverse().find((i) => i < row);
    if (next === undefined) return;
    scrollToRow(next);
    lastJump.current = { rows, row: next, top: element.scrollTop };
    let end = next + 1;
    if (rows[next]?.type !== "hunk")
      while (changedRow(rows[end])) end += 1;
    setJumpMark((mark) => ({
      rows,
      start: next,
      end,
      count: (mark?.count ?? 0) + 1,
    }));
  };
  const siblingIndex = target.siblings.indexOf(target.file);
  const openSibling = (step: number) => {
    const file = target.siblings[siblingIndex + step];
    if (file) {
      setFullContext(false);
      setForce(false);
      openDiff(path, { ...target, file });
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // The menu of an annotation has used the key.
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      if (find.shown) {
        event.preventDefault();
        event.stopPropagation();
        find.close();
      } else if (!embedded) close(path);
    }
    else if (event.key === "F7") {
      event.preventDefault();
      jumpHunk(!event.shiftKey);
    }
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(
    rows.length,
    Math.ceil((scrollTop + viewport) / ROW_HEIGHT) + OVERSCAN,
  );
  const [directory, name] = splitPath(target.file);
  const sourceLabel =
    target.source.kind === "commit"
      ? t("diff.source.commit", { oid: shortOid(target.source.oid) })
      : target.source.kind === "versions"
        ? target.source.from
          ? t("diff.source.versions", {
              from: shortOid(target.source.from),
              to: target.source.to
                ? shortOid(target.source.to)
                : t("diff.source.workingTree"),
            })
          : t("diff.source.added", { to: shortOid(target.source.to ?? "") })
        : t(`diff.source.${target.source.kind}`);
  const workingFile =
    target.source.kind === "unstaged" || target.source.kind === "staged";

  const body = () => {
    if (error) {
      return (
        <p role="alert" className="select-text p-6 text-danger">
          {errorText(error)}
        </p>
      );
    }
    // Not held back by the size of a diff Git made of it as text.
    if (
      RASTER_EXTENSIONS.test(target.file) ||
      (svgPreview && SVG_EXTENSION.test(target.file))
    )
      return <ImageCompare path={path} target={target} />;
    if (!diff) return <p className="p-6 text-muted">{t("common.loading")}</p>;
    if (diff.tooLarge) {
      return (
        <div className="flex flex-col items-start gap-2 p-6">
          <p>{t("diff.tooLarge", { size: Math.round(diff.size / 1024) })}</p>
          <Button
            className="border border-subtle"
            onClick={() => {
              setForce(true);
            }}
          >
            {t("diff.showAnyway")}
          </Button>
        </div>
      );
    }
    if (diff.binary) {
      return IMAGE_EXTENSIONS.test(target.file) ? (
        <ImageCompare path={path} target={target} />
      ) : (
        <p className="p-6 text-muted">{t("diff.binary")}</p>
      );
    }
    if (diff.hunks.length === 0)
      return (
        <p className="p-6 text-muted">
          {t(diff.oldPath ? "diff.renamedOnly" : "diff.noChanges")}
        </p>
      );
    const views = [];
    for (let index = first; index < last; index++) {
      const row = rows[index];
      if (!row) continue;
      views.push(
        <RowView
          key={index}
          row={row}
          index={index}
          split={split}
          rendering={rendering}
          hunkAction={row.type === "hunk" ? hunkAction : null}
          hunkLabel={t(`diff.${verb}Hunk`)}
          onShowAll={showAll}
        />,
      );
    }
    return (
      <>
        <div
          ref={scrollRef}
          className={`relative min-h-0 flex-1 font-mono text-xs leading-5 focus:outline-none ${split ? "overflow-y-auto overflow-x-hidden" : "overflow-auto"}`}
          onScroll={(event) => {
            setScrollTop(event.currentTarget.scrollTop);
          }}
          onCopy={(event) => {
            const text = selectedCode(event.currentTarget);
            if (text === null) return;
            event.clipboardData.setData("text/plain", text);
            event.preventDefault();
          }}
          onWheel={(event) => {
            // Sideways wheel or Shift+wheel moves both halves together.
            const bar = sideBar.current;
            if (!split || !bar) return;
            const delta =
              event.deltaX !== 0
                ? event.deltaX
                : event.shiftKey
                  ? event.deltaY
                  : 0;
            if (delta !== 0) bar.scrollLeft += delta;
          }}
        >
          <div
            className="relative min-w-full"
            style={{ height: rows.length * ROW_HEIGHT, width: contentWidth }}
          >
            {views}
            {jumpMark?.rows === rows ? (
              <div
                key={jumpMark.count}
                aria-hidden
                className="diff-jump-mark pointer-events-none absolute inset-x-0 z-10 rounded-sm ring-2 ring-inset ring-accent"
                style={{
                  top: jumpMark.start * ROW_HEIGHT,
                  height: (jumpMark.end - jumpMark.start) * ROW_HEIGHT,
                }}
              />
            ) : null}
          </div>
        </div>
        {split ? (
          <div
            ref={sideBar}
            aria-hidden
            // Always visible, and as tall as its scrollbar: WebKitGTK would
            // otherwise draw an overlay bar that shows only on hover.
            className="visible-scrollbar h-2.5 shrink-0 overflow-x-auto overflow-y-hidden border-t border-subtle font-mono text-xs"
            onScroll={(event) => {
              setShift(event.currentTarget.scrollLeft);
            }}
          >
            {/* Its range is how much a half's longest line overflows: the
                code of a half is half the width less its gutter. */}
            <div
              className="h-px"
              style={{ width: `calc(50% + ${String(widest)}ch + ${annotations ? "15rem" : "6rem"})` }}
            />
          </div>
        ) : null}
      </>
    );
  };

  return (
    <div
      ref={root}
      className="flex h-full min-h-0 flex-col outline-none"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
        {embedded ? null : (
          <IconButton
            label={t("diff.close")}
            onClick={() => {
              close(path);
            }}
          >
            <X size={15} />
          </IconButton>
        )}
        <span className="min-w-0 truncate" title={target.file}>
          {diff?.oldPath ? (
            <span className="text-muted">{diff.oldPath} → </span>
          ) : null}
          <span className="text-muted">{directory}</span>
          <span className="font-semibold">{name}</span>
        </span>
        <span className="shrink-0 rounded border border-subtle px-1.5 text-[11px] text-muted">
          {sourceLabel}
        </span>
        {diff?.newMode ? (
          <span className="shrink-0 text-[11px] text-muted">
            {t("diff.mode", { from: diff.oldMode ?? "", to: diff.newMode })}
          </span>
        ) : null}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-1 whitespace-nowrap">
          {selected.size > 0 ? (
            <Button
              variant="primary"
              className="h-6"
              disabled={busy}
              onClick={applySelectedLines}
            >
              {t(`diff.${verb}Lines`, { count: selected.size })}
            </Button>
          ) : null}
          {embedded ? null : (
            <>
              {workingFile && !diff?.deletedFile ? (
                <Button
                  className="h-6"
                  onClick={() => {
                    useEditor.getState().open(path, target.file);
                  }}
                >
                  {t("files.menu.edit")}
                </Button>
              ) : null}
              <Button
                className="h-6"
                onClick={() => {
                  openFileView(path, target.file, "history");
                }}
              >
                {t("fileView.history")}
              </Button>
              {target.source.kind !== "staged" ? (
                <Button
                  className="h-6"
                  onClick={() => {
                    openFileView(
                      path,
                      target.file,
                      "blame",
                      target.source.kind === "commit"
                        ? target.source.oid
                        : null,
                    );
                  }}
                >
                  {t("fileView.blame")}
                </Button>
              ) : null}
            </>
          )}
          {workingFile ? (
            <Button
              className="h-6 border border-subtle"
              disabled={busy}
              onClick={() =>
                void (staged
                  ? staging.unstage(path, filePaths)
                  : staging.stage(path, filePaths))
              }
            >
              {t(`diff.${verb}File`)}
            </Button>
          ) : null}
          {rows.length > 0 ? <FindButton find={find} /> : null}
          <IconButton
            label={`${t("diff.previousChange")} (Shift+F7)`}
            onClick={() => {
              jumpHunk(false);
            }}
          >
            <ArrowUp size={14} />
          </IconButton>
          <IconButton
            label={`${t("diff.nextChange")} (F7)`}
            onClick={() => {
              jumpHunk(true);
            }}
          >
            <ArrowDown size={14} />
          </IconButton>
          {embedded ? null : (
            <>
              <IconButton
                label={t("diff.previousFile")}
                disabled={siblingIndex <= 0}
                onClick={() => {
                  openSibling(-1);
                }}
              >
                <ArrowLeft size={14} />
              </IconButton>
              <IconButton
                label={t("diff.nextFile")}
                disabled={
                  siblingIndex < 0 || siblingIndex >= target.siblings.length - 1
                }
                onClick={() => {
                  openSibling(1);
                }}
              >
                <ArrowRight size={14} />
              </IconButton>
            </>
          )}
          <IconButton
            label={t(split ? "diff.unified" : "diff.split")}
            onClick={() => {
              update({ diffLayout: split ? "unified" : "split" });
            }}
          >
            {split ? <Rows2 size={14} /> : <Columns2 size={14} />}
          </IconButton>
          {annotated.possible ? (
            <Button
              className="h-6 border border-subtle aria-pressed:border-accent aria-pressed:text-accent"
              aria-pressed={diffAnnotate}
              title={t("diff.annotateHint")}
              onClick={() => {
                update({ diffAnnotate: !diffAnnotate });
              }}
            >
              {t("diff.annotate")}
            </Button>
          ) : null}
          {SVG_EXTENSION.test(target.file) && diff && !diff.binary ? (
            <Button
              className="h-6 border border-subtle aria-pressed:border-accent aria-pressed:text-accent"
              aria-pressed={svgPreview}
              onClick={() => {
                setSvgPreview(!svgPreview);
              }}
            >
              {t("diff.svgPreview")}
            </Button>
          ) : null}
          <Button
            className="h-6 border border-subtle"
            aria-pressed={fullContext}
            onClick={() => {
              setFullContext(!fullContext);
            }}
          >
            {t(fullContext ? "diff.changesOnly" : "diff.wholeFile")}
          </Button>
          <Button
            className="h-6 border border-subtle aria-pressed:border-accent aria-pressed:text-accent"
            aria-pressed={diffIgnoreWhitespace}
            title={t("diff.whitespaceHint")}
            onClick={() => {
              update({ diffIgnoreWhitespace: !diffIgnoreWhitespace });
            }}
          >
            {t("diff.ignoreWhitespace")}
          </Button>
        </span>
      </div>
      <FindBar find={find} input={input}>
        {fullContext ? null : (
          <Button
            className="h-6 border border-subtle"
            onClick={() => {
              setFullContext(true);
            }}
          >
            {t("find.wholeFile")}
          </Button>
        )}
      </FindBar>
      {diffAnnotate && annotated.possible && annotated.failed ? (
        <p
          role="status"
          className="shrink-0 border-b border-subtle bg-surface px-3 py-1 text-xs text-muted"
        >
          {t("diff.annotateFailed")}
        </p>
      ) : null}
      {body()}
      {annotationMenu ? (
        <ContextMenu
          x={annotationMenu.x}
          y={annotationMenu.y}
          items={[
            {
              label: t("fileView.showChange"),
              onSelect: () => {
                const { oid, path: file } = annotationMenu.commit;
                openDiff(path, {
                  file,
                  source: { kind: "commit", oid },
                  siblings: [],
                });
              },
            },
            {
              label: t("fileView.menu.showInGraph"),
              onSelect: () => {
                showInGraph(path, annotationMenu.commit.oid);
              },
            },
            {
              label: t("graph.menu.copySha"),
              separatorBefore: true,
              onSelect: () => {
                staging.copyText(
                  annotationMenu.commit.oid,
                  t("details.copied"),
                );
              },
            },
          ]}
          onClose={() => {
            setAnnotationMenu(null);
          }}
        />
      ) : null}
    </div>
  );
}
