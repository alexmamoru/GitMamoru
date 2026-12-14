import { Cloud, GitBranch, Tag } from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { ContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { toAppError } from "../../services/ipc";
import { type GraphView as GraphState, WORKING_TREE, useGraph } from "../../stores/graph";
import { reportError } from "../../stores/notifications";
import { useSettings } from "../../stores/settings";
import { GRAPH_ROW_HEIGHT } from "../../stores/settingsModel";
import type { RepoTab } from "../../stores/tabs";
import type { Changes } from "../../types/generated/Changes";
import type { GraphRow } from "../../types/generated/GraphRow";
import type { RefInfo } from "../../types/generated/RefInfo";
import { shortOid } from "../../utils/git";
import { LANE_COLORS, drawGraph, graphWidth, laneColor } from "./draw";
import { GraphFilters } from "./GraphFilters";

const OVERSCAN = 12;
const REFS_WIDTH = 190;
const AUTHOR_WIDTH = 150;
const DATE_WIDTH = 140;
const SHA_WIDTH = 80;
const MAX_GRAPH_WIDTH = 320;
/** Placeholder rows shown below the loaded ones while history is still being read. */
const TAIL = 60;

interface Columns {
  graph: number;
  author: boolean;
  date: boolean;
  sha: boolean;
}

/** A label to show next to a commit. */
interface Label {
  key: string;
  text: string;
  kind: RefInfo["kind"] | "head";
  current: boolean;
}

function labelsByCommit(state: GraphState): Map<string, Label[]> {
  const map = new Map<string, Label[]>();
  const add = (oid: string, label: Label) => {
    map.set(oid, [...(map.get(oid) ?? []), label]);
  };
  const info = state.info;
  if (!info) return map;
  if (info.head.kind === "detached") add(info.head.oid, { key: "HEAD", text: "HEAD", kind: "head", current: true });
  const order = { local: 0, remote: 1, tag: 2 } as const;
  [...info.refs]
    .sort((a, b) => Number(b.isHead) - Number(a.isHead) || order[a.kind] - order[b.kind])
    .forEach((ref) => {
      add(ref.oid, { key: ref.fullName, text: ref.name, kind: ref.kind, current: ref.isHead });
    });
  return map;
}

const LABEL_ICON = { local: GitBranch, remote: Cloud, tag: Tag, head: GitBranch } as const;

function Labels({ labels, color }: { labels: Label[]; color: string }) {
  const first = labels[0];
  if (!first) return null;
  const Icon = LABEL_ICON[first.kind];
  const rest = labels.length - 1;
  return (
    <span className="flex min-w-0 items-center gap-1" title={labels.map((l) => l.text).join("\n")}>
      <span
        className={`flex min-w-0 items-center gap-1 rounded border-l-[3px] bg-raised px-1.5 text-xs leading-5 ${first.current ? "font-semibold text-fg" : "text-fg"}`}
        style={{ borderLeftColor: color }}
      >
        <Icon size={11} className="shrink-0 text-muted" />
        <span className="truncate">{first.current && first.kind === "local" ? `✓ ${first.text}` : first.text}</span>
      </span>
      {rest > 0 ? <span className="shrink-0 text-xs text-muted">+{rest}</span> : null}
    </span>
  );
}

interface RowProps {
  row: GraphRow | undefined;
  index: number;
  top: number;
  height: number;
  selected: boolean;
  labels: Label[] | undefined;
  colors: readonly string[];
  columns: Columns;
  changes: Changes | null;
  formatDate: (seconds: number) => string;
  onSelect: (index: number, row: GraphRow) => void;
  onMenu: (event: MouseEvent, row: GraphRow) => void;
}

const Row = memo(function Row(props: RowProps) {
  const { t } = useTranslation();
  const { row, index, top, height, selected, labels, colors, columns, changes } = props;
  const style = { top, height };
  if (!row) {
    return (
      <div className="absolute inset-x-0 flex items-center" style={style} aria-hidden>
        <span className="h-2 w-1/3 rounded bg-raised" style={{ marginLeft: REFS_WIDTH + columns.graph }} />
      </div>
    );
  }
  const dim = row.matched === false;
  const wip = row.kind === "workingTree";
  return (
    <div
      role="row"
      aria-selected={selected}
      className={`absolute inset-x-0 flex cursor-default items-center text-[13px] ${selected ? "bg-accent/20" : "hover:bg-raised"} ${dim ? "opacity-45" : ""}`}
      style={style}
      onClick={() => {
        props.onSelect(index, row);
      }}
      onContextMenu={(event) => {
        props.onMenu(event, row);
      }}
    >
      <div className="flex shrink-0 items-center overflow-hidden px-2" style={{ width: REFS_WIDTH }}>
        {labels ? <Labels labels={labels} color={laneColor(colors, row.color)} /> : null}
      </div>
      <div className="shrink-0" style={{ width: columns.graph }} />
      <div className="min-w-0 flex-1 truncate pr-3">
        {wip ? (
          <span
            className="italic text-muted"
            title={
              changes
                ? t("graph.workingTreeCounts", {
                    staged: changes.staged,
                    unstaged: changes.unstaged,
                    untracked: changes.untracked,
                  })
                : undefined
            }
          >
            {changes ? (
              <span className="mr-2 not-italic">
                {(
                  [
                    ["staged", "✓", "text-success"],
                    ["unstaged", "✎", "text-accent"],
                    ["untracked", "+", "text-success"],
                  ] as const
                )
                  .filter(([key]) => changes[key] > 0)
                  .map(([key, mark, color]) => (
                    <span key={key} className={`mr-2 ${color}`}>
                      {mark} {changes[key]}
                    </span>
                  ))}
              </span>
            ) : null}
            {t("graph.workingTree")}
          </span>
        ) : (
          <span className={row.parents.length > 1 ? "text-muted" : "text-fg"}>{row.subject}</span>
        )}
      </div>
      {columns.author ? (
        <div className="shrink-0 truncate pr-3 text-muted" style={{ width: AUTHOR_WIDTH }}>
          {row.authorName}
        </div>
      ) : null}
      {columns.date ? (
        <div className="shrink-0 truncate pr-3 text-muted" style={{ width: DATE_WIDTH }}>
          {wip ? "" : props.formatDate(row.committerTime)}
        </div>
      ) : null}
      {columns.sha ? (
        <div className="shrink-0 pr-3 font-mono text-xs text-muted" style={{ width: SHA_WIDTH }}>
          {wip ? "" : shortOid(row.oid)}
        </div>
      ) : null}
    </div>
  );
});

function Header({ columns }: { columns: Columns }) {
  const { t } = useTranslation();
  const cell = "shrink-0 truncate pr-3";
  return (
    <div className="flex h-7 shrink-0 items-center border-b border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted">
      <div className={`${cell} px-2`} style={{ width: REFS_WIDTH }}>
        {t("graph.columns.refs")}
      </div>
      <div className={cell} style={{ width: columns.graph }}>
        {t("graph.columns.graph")}
      </div>
      <div className="min-w-0 flex-1 truncate pr-3">{t("graph.columns.message")}</div>
      {columns.author ? (
        <div className={cell} style={{ width: AUTHOR_WIDTH }}>
          {t("graph.columns.author")}
        </div>
      ) : null}
      {columns.date ? (
        <div className={cell} style={{ width: DATE_WIDTH }}>
          {t("graph.columns.date")}
        </div>
      ) : null}
      {columns.sha ? (
        <div className={cell} style={{ width: SHA_WIDTH }}>
          SHA
        </div>
      ) : null}
    </div>
  );
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    reportError(toAppError(error));
  }
}

/** The commit graph of one repository: virtualised rows over a canvas (RENDER-1..5). */
export function GraphView({ tab, changes }: { tab: RepoTab; changes: Changes | null }) {
  const { t, i18n } = useTranslation();
  const view = useGraph((state) => state.graphs[tab.path]);
  const ensure = useGraph((state) => state.ensure);
  const select = useGraph((state) => state.select);
  const { graphDensity, graphShowAuthor, graphShowDate, graphShowSha, theme } = useSettings();
  const rowHeight = GRAPH_ROW_HEIGHT[graphDensity];
  const colors = LANE_COLORS[theme];

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(600);
  const [menu, setMenu] = useState<{ x: number; y: number; row: GraphRow } | null>(null);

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
  }, [view?.status]);

  const total = view ? (view.done ? view.loaded : view.loaded + TAIL) : 0;
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const last = Math.min(total, Math.ceil((scrollTop + viewport) / rowHeight) + OVERSCAN);
  const columns: Columns = {
    graph: Math.min(MAX_GRAPH_WIDTH, graphWidth(view?.width ?? 1)),
    author: graphShowAuthor,
    date: graphShowDate,
    sha: graphShowSha,
  };
  const selectedIndex = view?.selected?.index ?? null;
  const labels = useMemo(() => (view ? labelsByCommit(view) : new Map<string, Label[]>()), [view?.info]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view?.session) ensure(tab.path, first, last);
  }, [ensure, tab.path, view?.session, first, last]);

  // Draw the lines of the visible rows.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view) return;
    const ratio = window.devicePixelRatio || 1;
    const height = (last - first) * rowHeight;
    canvas.width = Math.round(columns.graph * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, columns.graph, height);
    const rows = Array.from({ length: last - first }, (_, k) => view.rows.get(first + k));
    const style = getComputedStyle(document.documentElement);
    drawGraph(ctx, rows, first, {
      rowHeight,
      colors,
      background: style.getPropertyValue("--gm-canvas").trim() || "#000",
      ring: style.getPropertyValue("--gm-text").trim() || "#fff",
      selectedIndex,
    });
  }, [view, first, last, rowHeight, colors, columns.graph, selectedIndex, theme]);

  // Keep the selection visible when it changes from elsewhere (keyboard, side panel, search).
  useEffect(() => {
    const element = scrollRef.current;
    if (selectedIndex === null || !element) return;
    const top = selectedIndex * rowHeight;
    if (top < element.scrollTop || top + rowHeight > element.scrollTop + element.clientHeight) {
      element.scrollTop = Math.max(0, top - element.clientHeight / 2);
    }
  }, [selectedIndex, rowHeight]);

  const onSelect = useCallback(
    (index: number, row: GraphRow) => {
      select(tab.path, row.kind === "workingTree" ? WORKING_TREE : row.oid, index);
    },
    [select, tab.path],
  );

  const onMenu = useCallback((event: MouseEvent, row: GraphRow) => {
    event.preventDefault();
    if (row.kind === "workingTree") return;
    setMenu({ x: event.clientX, y: event.clientY, row });
  }, []);

  const formatter = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }),
    [i18n.language],
  );
  const formatDate = useCallback((seconds: number) => formatter.format(seconds * 1000), [formatter]);

  if (!view || (view.status === "loading" && view.loaded === 0)) {
    return <p className="p-6 text-muted">{t("common.loading")}</p>;
  }
  if (view.status === "error") {
    return (
      <p role="alert" className="select-text p-6 text-danger">
        {t("graph.loadFailed")} {view.error ? `${t(`errors.${view.error.code}`)} ${view.error.detail ?? ""}` : ""}
      </p>
    );
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const pageRows = Math.max(1, Math.floor(viewport / rowHeight) - 1);
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: pageRows, PageUp: -pageRows };
    let target: number | null = null;
    if (event.key in steps) target = (selectedIndex ?? -1) + (steps[event.key] ?? 0);
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") {
      event.preventDefault();
      void useGraph.getState().revealEnd(tab.path);
      return;
    }
    if (target === null) return;
    event.preventDefault();
    const index = Math.min(Math.max(0, target), Math.max(0, view.loaded - 1));
    const row = view.rows.get(index);
    if (row) onSelect(index, row);
    else ensure(tab.path, index, index + 1);
  };

  const menuItems = (row: GraphRow): MenuItem[] => [
    { label: t("graph.menu.copySha"), onSelect: () => void copy(row.oid) },
    { label: t("graph.menu.copyMessage"), onSelect: () => void copy(row.subject) },
    { label: t("graph.menu.checkout"), phase: 4, separatorBefore: true },
    { label: t("graph.menu.createBranch"), phase: 4 },
    { label: t("graph.menu.cherryPick"), phase: 5, separatorBefore: true },
    { label: t("graph.menu.revert"), phase: 5 },
    { label: t("graph.menu.reset"), phase: 5 },
    { label: t("graph.menu.createTag"), phase: 5, separatorBefore: true },
  ];

  const rows = [];
  for (let index = first; index < last; index++) {
    const row = view.rows.get(index);
    rows.push(
      <Row
        key={index}
        row={row}
        index={index}
        top={index * rowHeight}
        height={rowHeight}
        selected={index === selectedIndex}
        labels={row ? labels.get(row.oid) : undefined}
        colors={colors}
        columns={columns}
        changes={changes}
        formatDate={formatDate}
        onSelect={onSelect}
        onMenu={onMenu}
      />,
    );
  }

  return (
    <div className="flex h-full flex-col">
      <GraphFilters key={tab.path} path={tab.path} view={view} />
      <Header columns={columns} />
      <div
        ref={scrollRef}
        role="grid"
        aria-label={t("graph.title")}
        aria-rowcount={view.done ? view.loaded : -1}
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden focus:outline-none"
        onScroll={(event) => {
          setScrollTop(event.currentTarget.scrollTop);
        }}
        onKeyDown={onKeyDown}
      >
        <div className="relative" style={{ height: total * rowHeight }}>
          {rows}
          <canvas
            ref={canvasRef}
            aria-hidden
            className="pointer-events-none absolute z-10"
            style={{ top: first * rowHeight, left: REFS_WIDTH, width: columns.graph, height: (last - first) * rowHeight }}
          />
        </div>
        {view.done && view.loaded === 0 ? <p className="p-6 text-center text-muted">{t("graph.empty")}</p> : null}
      </div>
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.row)}
          onClose={() => {
            setMenu(null);
          }}
        />
      ) : null}
    </div>
  );
}
