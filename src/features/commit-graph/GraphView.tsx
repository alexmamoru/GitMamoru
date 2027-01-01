import {
  Archive,
  GitPullRequest,
  Cloud,
  TreeDeciduous,
  Laptop,
  Pencil,
  Tag,
  TriangleAlert,
} from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useHoverTip } from "../../components/ui/hoverTip";
import { useTranslation } from "react-i18next";
import { dateLocale } from "../../utils/time";

import { ContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { beginDrag } from "../../utils/drag";
import { activateRef, refExtraItems, refMenuItems } from "../branches/refMenu";
import { useTagDialogs } from "../../stores/tagDialogs";
import { useOperationDialogs } from "../../stores/operationDialogs";
import { operationActions } from "../../app/operationActions";
import { stashActions } from "../../app/stashActions";
import { isUnbroken, multiCommits } from "../../app/multiCommits";
import { useStashDialogs } from "../../stores/stashDialogs";
import { useSyncDialogs } from "../../stores/syncDialogs";
import { staging } from "../../app/stagingActions";
import {
  branchWebUrl,
  commitWebUrl,
  repositoryWebUrl,
} from "../../utils/remoteLinks";
import { branchesInOtherWorktrees, useRepoState } from "../../stores/repoState";
import { useCommitDrafts } from "../../stores/commitDrafts";
import { useHosting } from "../../stores/hosting";
import { ProviderIcon } from "../hosting/ProviderIcon";
import type { ProviderKind } from "../../types/generated/ProviderKind";
import { compareWithHead, useCompare } from "../../stores/compare";
import { useBranchDialogs } from "../../stores/branchDialogs";
import { ipc, toAppError } from "../../services/ipc";
import i18n from "../../i18n";
import {
  type GraphView as GraphViewState,
  PAGE_SIZE,
  WORKING_TREE,
  branchLine,
  onHeadLine,
  graphRow,
  rowKey,
  useGraph,
} from "../../stores/graph";
import { notifySuccess, reportError } from "../../stores/notifications";
import { useSettings } from "../../stores/settings";
import {
  DEFAULT_GRAPH_COLUMNS,
  GRAPH_COLUMN_LIMITS,
  GRAPH_ROW_HEIGHT,
  TEXT_COLUMN_LIMITS,
} from "../../stores/settingsModel";
import type { RepoTab } from "../../stores/tabs";
import type { Changes } from "../../types/generated/Changes";
import type { GraphRow } from "../../types/generated/GraphRow";
import type { Worktree } from "../../types/generated/Worktree";
import { openRepository } from "../../app/repositoryActions";
import type { RefInfo } from "../../types/generated/RefInfo";
import { type Label, labelsByCommit, shownName } from "./refLabels";
import { shortOid } from "../../utils/git";
import {
  BAND_SHARE,
  FULL_GUTTER,
  LANE_COLORS,
  drawGraph,
  graphWidth,
  laneColor,
  laneWidthFor,
  nodeShape,
} from "./draw";
import { GraphFilters } from "./GraphFilters";
import { TraceBadges, TraceBar } from "./TraceBar";
import { type TraceMark, litRow, traceView } from "./trace";
import { taskMenuItems } from "../trackers/taskMenu";
import { combineItems } from "../branches/combineMenu";
import { useCherryPickPrompt } from "../../stores/cherryPickPrompt";
import {
  requestsByBranch,
  useMergeRequests,
} from "../../stores/mergeRequests";
import type { MergeRequest } from "../../types/generated/MergeRequest";
import { mergeRequestItem } from "../merge-requests/mergeRequestMenu";
import {
  authorImage,
  useAuthorAvatarsVersion,
  useAvatarAccount,
} from "./authorAvatars";

const OVERSCAN = 12;
/** Column widths at 100 % zoom. */
const BASE = {
  refs: 190,
  author: 150,
  date: 140,
  sha: 80,
  font: 13,
  header: 11,
} as const;
/** Share of the graph area the graph column takes at most when sized automatically. */
const AUTO_GRAPH_SHARE = 0.4;
/** Automatic width never goes below this, about six lanes in the full style. */
const AUTO_GRAPH_MIN = 150;
/** Width always left for commit messages. */
const MESSAGE_MIN = 220;
/** Below this width of the messages, other columns are left out. */
const MESSAGE_FIT = 140;
/** Placeholder rows shown below the loaded ones while history is still being read. */
const TAIL = 60;

interface Columns {
  /** Widths in pixels, already scaled by the zoom. */
  refs: number;
  author: number;
  date: number;
  sha: number;
  graph: number;
  font: number;
  /** Rows continue the lane-coloured band behind the text (full style). */
  band: boolean;
  showAuthor: boolean;
  showDate: boolean;
  showSha: boolean;
}

/** A label to show next to a commit. */
// Local branches show a computer, as in the refs panel. A branch mark is
// planned for branches with a merge request (a later phase).
const LABEL_ICON = {
  local: Laptop,
  remote: Cloud,
  tag: Tag,
  head: Laptop,
} as const;

/** Remotes on a connected server: their labels show the provider's mark. */
const HostedRemotes = createContext<ReadonlyMap<string, ProviderKind>>(
  new Map(),
);

function RemoteMark({ remote, current }: { remote: string; current: boolean }) {
  const provider = useContext(HostedRemotes).get(remote);
  const className = `shrink-0 ${current ? "" : "text-muted"}`;
  return provider ? (
    <span className={className} aria-label={remote}>
      <ProviderIcon provider={provider} size={12} />
    </span>
  ) : (
    <Cloud size={12} className={className} aria-label={remote} />
  );
}

/** Open merge requests by source branch, for the marks on branch labels. */
interface BranchRequests {
  path: string;
  /** The remote of the linked project: its branches are the sources. */
  remote: string | null;
  byBranch: ReadonlyMap<string, MergeRequest[]>;
}

const BranchRequestsContext = createContext<BranchRequests>({
  path: "",
  remote: null,
  byBranch: new Map(),
});

/** The open merge requests from the branch of a label. */
function labelRequests(label: Label, requests: BranchRequests): MergeRequest[] {
  if (label.kind === "local")
    return requests.byBranch.get(label.text) ?? [];
  if (
    label.kind === "remote" &&
    requests.remote !== null &&
    label.remotes.includes(requests.remote)
  )
    return requests.byBranch.get(label.text) ?? [];
  return [];
}

/** Text for the hover tip: each merge request and where it goes. */
function requestsTip(mrs: readonly MergeRequest[]): string {
  return mrs
    .map((mr) => `!${String(mr.iid)} ${mr.title} → ${mr.targetBranch}`)
    .join("\n");
}

/**
 * The merge request mark after a branch name, as in the reference; a click
 * opens the merge request (the first when there are several).
 */
function RequestMark({
  mrs,
  path,
  current,
}: {
  mrs: readonly MergeRequest[];
  path: string;
  current: boolean;
}) {
  const first = mrs[0];
  if (!first) return null;
  return (
    <button
      type="button"
      aria-label={requestsTip(mrs)}
      className={`flex shrink-0 items-center gap-0.5 hover:text-accent ${current ? "" : "text-success"}`}
      onClick={(event) => {
        event.stopPropagation();
        useMergeRequests.getState().show(path, first.iid);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
      }}
    >
      <GitPullRequest size={12} />
      {mrs.length > 1 ? (
        <span className="text-[0.85em]">{mrs.length}</span>
      ) : null}
    </button>
  );
}

/** One branch or tag label: lane colour on the left, kind icon, name. */
function LabelChip({
  label,
  color,
  onClick,
  onDoubleClick,
  onContextMenu,
}: {
  label: Label;
  color: string;
  onClick?: (event: MouseEvent) => void;
  onDoubleClick?: () => void;
  onContextMenu?: (event: MouseEvent) => void;
}) {
  const Icon = LABEL_ICON[label.kind];
  const requests = useContext(BranchRequestsContext);
  const mrs = labelRequests(label, requests);
  const base =
    label.kind === "head"
      ? null
      : label.worktree
        ? `${label.title}\n${i18n.t("worktrees.inWorktree", { folder: label.worktree })}`
        : label.title;
  const tip =
    mrs.length > 0 ? [base, requestsTip(mrs)].filter(Boolean).join("\n") : base;
  const hover = useHoverTip(tip);
  return (
    <span
      role="listitem"
      onMouseEnter={hover.show}
      onMouseLeave={hover.hide}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      style={
        label.current
          ? {
              borderLeftColor: color,
              backgroundColor: color,
              color: "var(--gm-canvas)",
            }
          : { borderLeftColor: color }
      }
      className={`flex min-w-0 cursor-pointer hover:brightness-125 items-center gap-1 rounded border-l-[3px] bg-raised px-2 text-[1em] leading-[1.75] text-fg ${label.current ? "font-semibold" : ""}`}
    >
      {label.kind === "remote" ? null : (
        <Icon
          size={12}
          className={`shrink-0 ${label.current ? "" : "text-muted"}`}
        />
      )}
      {/* One mark per remote: GitLab's for connected instances, else a cloud. */}
      {label.remotes.map((remote) => (
        <RemoteMark key={remote} remote={remote} current={label.current} />
      ))}
      {label.worktree ? (
        <TreeDeciduous
          size={12}
          className={`shrink-0 ${label.current ? "" : "text-accent"}`}
          aria-label={i18n.t("worktrees.inWorktree", {
            folder: label.worktree,
          })}
        />
      ) : null}
      <span className="truncate">
        {label.current && label.kind === "local"
          ? `✓ ${label.text}`
          : label.text}
      </span>
      <RequestMark mrs={mrs} path={requests.path} current={label.current} />
      {hover.tip}
    </span>
  );
}

/** What can be done with a label: double click checks out, right click opens its menu. */
interface LabelActions {
  /** Click: selects the commit and, for a branch, brings its line forward. */
  onChoose: (fullName: string) => void;
  onActivate: (fullName: string) => void;
  onMenu: (x: number, y: number, fullName: string) => void;
}

/** How long the list stays after the pointer leaves, so it can reach the list. */
const LIST_CLOSE_DELAY_MS = 200;

/**
 * The labels of a commit: the first one and "+N". Hovering shows all of them
 * in a list under the first, drawn over the graph so the column does not cut
 * it. The list stays while the pointer is on it; its labels can be double
 * clicked (checkout) or right clicked (menu).
 */
function Labels({
  labels,
  color,
  actions,
}: {
  labels: Label[];
  color: string;
  actions: LabelActions;
}) {
  const [open, setOpen] = useState<{
    left: number;
    top: number;
    fontSize: string;
  } | null>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keep = () => {
    if (closing.current !== null) clearTimeout(closing.current);
    closing.current = null;
  };
  const closeSoon = () => {
    keep();
    closing.current = setTimeout(() => {
      setOpen(null);
    }, LIST_CLOSE_DELAY_MS);
  };
  useEffect(() => keep, []);
  // The list stays where it opened; scrolling the graph closes it.
  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(null);
    };
    window.addEventListener("wheel", close, { capture: true, passive: true });
    return () => {
      window.removeEventListener("wheel", close, { capture: true });
    };
  }, [open]);
  const first = labels[0];
  if (!first) return null;
  const rest = labels.length - 1;
  const chip = (label: Label, onDone?: () => void) => (
    <LabelChip
      key={label.key}
      label={label}
      color={color}
      onClick={(event) => {
        event.stopPropagation();
        // The open list stays: a double click on a branch in it checks it out.
        actions.onChoose(label.key);
      }}
      onDoubleClick={() => {
        onDone?.();
        actions.onActivate(label.key);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onDone?.();
        actions.onMenu(event.clientX, event.clientY, label.key);
      }}
    />
  );
  return (
    <span
      className="flex min-w-0 items-center gap-1"
      onMouseEnter={(event) => {
        keep();
        if (rest === 0) return;
        const box = event.currentTarget.getBoundingClientRect();
        setOpen({
          left: box.left,
          top: box.top,
          fontSize: getComputedStyle(event.currentTarget).fontSize,
        });
      }}
      onMouseLeave={closeSoon}
    >
      {chip(first)}
      {rest > 0 ? (
        <span className="shrink-0 text-[1em] text-muted">+{rest}</span>
      ) : null}
      {open
        ? createPortal(
            <div
              role="list"
              className="fixed z-50 flex max-w-80 flex-col gap-0.5 rounded-md border border-subtle bg-surface p-1 shadow-xl"
              style={{
                left: open.left - 4,
                top: open.top - 4,
                fontSize: open.fontSize,
              }}
              onMouseEnter={keep}
              onMouseLeave={closeSoon}
            >
              {labels.map((label) =>
                chip(label, () => {
                  setOpen(null);
                }),
              )}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}

/** The branch of a commit's line, shown faded while the row is hovered. */
function LineHint({ label }: { label: Label }) {
  const Icon = LABEL_ICON[label.kind];
  return (
    <span className="hidden min-w-0 items-center gap-1 rounded bg-raised/60 px-2 text-[1em] leading-[1.75] text-muted group-hover:flex">
      <Icon size={12} className="shrink-0" />
      <span className="truncate">{label.text}</span>
    </span>
  );
}

interface RowProps {
  row: GraphRow | undefined;
  /** Not on the chosen branch's line: its text columns fade. */
  faded: boolean;
  /** Not part of the highlighted branch: its labels fade too. */
  unlit: boolean;
  /** Where the highlighted branch starts or was merged. */
  mark: TraceMark | undefined;
  /** Branch of the commit's line when the commit has no label of its own. */
  hint: Label | undefined;
  index: number;
  top: number;
  height: number;
  selected: boolean;
  /** The checked-out commit: its label is joined to the graph by a line. */
  head: boolean;
  /** Shown instead of "uncommitted changes" while an operation waits on conflicts. */
  notice: string | null;
  /** The summary typed for the next commit; shown on the uncommitted-changes row. */
  wipMessage: string | null;
  labels: Label[] | undefined;
  colors: readonly string[];
  columns: Columns;
  changes: Changes | null;
  /** The other worktree of a worktree row. */
  worktree: Worktree | undefined;
  formatDate: (seconds: number) => string;
  onSelect: (
    index: number,
    row: GraphRow,
    with_?: { toggle: boolean; range: boolean },
  ) => void;
  onMenu: (x: number, y: number, row: GraphRow) => void;
  /** Double click on a row; applies a stash. */
  onActivate: (row: GraphRow) => void;
  labelActions: LabelActions;
}

/**
 * Row of the checked-out commit among the loaded pages, and the colour of the
 * line joining it to the uncommitted-changes row (always row 0).
 */
function headLink(
  pages: GraphViewState["pages"] | undefined,
  headOid: string | null,
): {
  headIndex: number | null;
  wipColor: number | null;
  wipEnd: number | null;
} {
  if (!pages || !headOid)
    return { headIndex: null, wipColor: null, wipEnd: null };
  const top = pages.get(0)?.[0];
  const wipColor =
    top?.kind === "workingTree"
      ? (top.edges.find((e) => e.kind === "out")?.color ?? null)
      : null;
  let wipEnd: number | null = null;
  for (const page of [...pages.keys()].sort((a, b) => a - b)) {
    const rows = pages.get(page) ?? [];
    for (const [at, row] of rows.entries()) {
      if (row.kind === "commit" && row.oid === headOid)
        return { headIndex: page * PAGE_SIZE + at, wipColor, wipEnd };
      // The first merge joining the uncommitted changes' line from the side.
      if (
        wipEnd === null &&
        wipColor !== null &&
        row.edges.some(
          (e) => e.kind === "out" && e.from !== e.to && e.color === wipColor,
        )
      )
        wipEnd = page * PAGE_SIZE + at;
    }
  }
  // HEAD is not loaded yet (far below the visible rows): the merge found
  // among the loaded rows still ends the dashed part.
  return { headIndex: null, wipColor, wipEnd };
}

/** Index of the loaded row of commit `oid`, if any. */
function findRowIndex(
  pages: GraphViewState["pages"],
  oid: string,
): number | null {
  for (const [page, rows] of pages) {
    const at = rows.findIndex((r) => r.kind === "commit" && r.oid === oid);
    if (at >= 0) return page * PAGE_SIZE + at;
  }
  return null;
}

/** A loaded row showing commit `oid`, if any. */
function findLoadedRow(
  pages: GraphViewState["pages"] | undefined,
  oid: string,
): GraphRow | undefined {
  if (!pages) return undefined;
  for (const rows of pages.values()) {
    const row = rows.find((r) => r.kind === "commit" && r.oid === oid);
    if (row) return row;
  }
  return undefined;
}

/**
 * Another worktree's uncommitted changes, as in the reference:
 * "// WIP ✎3 +7 on branch" and a button that opens that worktree.
 */
function WorktreeRowText({
  row,
  worktree,
}: {
  row: GraphRow;
  worktree: Worktree | undefined;
}) {
  const { t } = useTranslation();
  const added = worktree?.added ?? 0;
  const modified = Math.max(0, (worktree?.changes ?? 0) - added);
  const name =
    worktree?.branch ??
    row.subject.split("/").filter(Boolean).pop() ??
    row.subject;
  return (
    <span className="flex min-w-0 max-w-full items-center gap-2 text-muted">
      <span className="shrink-0 italic">// WIP</span>
      {modified > 0 ? (
        <span className="inline-flex shrink-0 items-center gap-1 text-warning">
          <Pencil size={12} aria-hidden />
          {modified}
        </span>
      ) : null}
      {added > 0 ? (
        <span className="shrink-0 text-success">+{added}</span>
      ) : null}
      <span className="min-w-0 truncate">
        {t("graph.worktreeOn", { name })}
      </span>
      <button
        type="button"
        className="shrink-0 rounded bg-success/85 px-1.5 text-[0.85em] font-medium leading-[1.6] text-canvas hover:bg-success"
        onClick={(event) => {
          event.stopPropagation();
          void openRepository(row.subject);
        }}
      >
        {t("graph.openWorktree")}
      </button>
    </span>
  );
}

const Row = memo(function Row(props: RowProps) {
  const { t } = useTranslation();
  const {
    row,
    index,
    top,
    height,
    selected,
    labels,
    colors,
    columns,
    changes,
  } = props;
  const style = { top, height, fontSize: columns.font };
  if (!row) {
    return (
      <div
        className="absolute inset-x-0 flex items-center"
        style={style}
        aria-hidden
      >
        <span
          className="h-2 w-1/3 rounded bg-raised"
          style={{ marginLeft: columns.refs + columns.graph }}
        />
      </div>
    );
  }
  const dim = row.matched === false;
  const wip = row.kind === "workingTree";
  const color = laneColor(colors, row.color);
  // The selected row is highlighted in its lane colour across the text columns.
  // Behind the text the selection is a neutral colour, so text stays readable;
  // the graph column shows the lane colour.
  // The checked-out commit keeps a faint band in its lane colour.
  const band = selected
    ? "var(--gm-selection)"
    : props.head
      ? `${color}30`
      : "transparent";
  return (
    <div
      role="row"
      aria-selected={selected}
      className={`group absolute inset-x-0 flex cursor-pointer items-center ${selected && !columns.band ? "bg-selection" : ""} ${columns.band ? "hover:brightness-125" : selected ? "" : "hover:bg-raised"} ${dim ? "opacity-45" : ""}`}
      style={
        columns.band || selected || props.head
          ? {
              ...style,
              ...(props.head && !selected && !columns.band
                ? { background: `${color}26` }
                : {}),
              // The highlight has the height of the graph's bands, centred in the row.
              background: columns.band
                ? `linear-gradient(to right, transparent ${String(columns.refs + columns.graph)}px, ${band} ${String(columns.refs + columns.graph)}px) center / 100% ${String(Math.round(height * BAND_SHARE))}px no-repeat`
                : undefined,
            }
          : style
      }
      onMouseDown={(event) => {
        // Shift and Ctrl choose rows; they must not select text.
        if (event.shiftKey || event.ctrlKey || event.metaKey)
          event.preventDefault();
      }}
      onClick={(event) => {
        props.onSelect(index, row, {
          toggle: event.ctrlKey || event.metaKey,
          range: event.shiftKey,
        });
      }}
      onDoubleClick={() => {
        props.onActivate(row);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        props.onMenu(event.clientX, event.clientY, row);
      }}
    >
      <div
        className={`flex shrink-0 items-center overflow-hidden px-2 ${props.unlit ? "opacity-40" : ""}`}
        style={{ width: columns.refs }}
      >
        {labels ? (
          <Labels labels={labels} color={color} actions={props.labelActions} />
        ) : props.hint ? (
          <LineHint label={props.hint} />
        ) : null}
        {props.head ? (
          <span
            aria-hidden
            className="-mr-2 ml-1 h-0.5 min-w-2 flex-1"
            style={{ background: color }}
          />
        ) : labels ? (
          // A thin line from the label to the graph, as in the reference.
          <span
            aria-hidden
            className={`relative -mr-2 ml-1 h-px min-w-2 flex-1 ${dim ? "opacity-10" : "opacity-25"}`}
            // Centred by flex the line may fall half a pixel off the graph's
            // line, which is drawn on the pixel row Math.round(height / 2).
            style={{
              background: color,
              top: Math.round(height / 2) - (height - 1) / 2,
            }}
          />
        ) : null}
      </div>
      <div className="shrink-0" style={{ width: columns.graph }} />
      {wip && props.notice ? (
        // The conflict notice spans the text columns, as in the reference.
        <div
          className="absolute inset-y-0.5 right-0 flex items-center gap-1.5 rounded-sm bg-caution/85 px-2 font-medium text-canvas"
          style={{ left: columns.refs + columns.graph }}
        >
          <TriangleAlert size={13} className="shrink-0" aria-hidden />
          <span className="truncate">{props.notice}</span>
        </div>
      ) : null}
      <div
        className={`min-w-0 flex-1 truncate pr-3 ${columns.band ? "pl-2" : ""} ${props.faded ? "opacity-35" : ""}`}
      >
        {props.mark ? <TraceBadges mark={props.mark} /> : null}
        {wip && props.notice ? null : wip ? (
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
                    ["unstaged", "✎", "text-warning"],
                    ["untracked", "+", "text-success"],
                  ] as const
                )
                  .filter(([key]) => changes[key] > 0)
                  .map(([key, mark, color]) => (
                    <span
                      key={key}
                      className={`mr-2 inline-flex items-center gap-1 ${color}`}
                    >
                      {key === "unstaged" ? (
                        <Pencil size={12} aria-hidden />
                      ) : (
                        mark
                      )}
                      {changes[key]}
                    </span>
                  ))}
              </span>
            ) : null}
            {props.wipMessage ? (
              <span className="not-italic text-fg">{props.wipMessage}</span>
            ) : (
              t("graph.workingTree")
            )}
          </span>
        ) : row.kind === "worktree" ? (
          <WorktreeRowText row={row} worktree={props.worktree} />
        ) : row.kind === "stash" ? (
          <span
            className="inline-flex min-w-0 items-center gap-1.5 text-fg"
            title={t("graph.stashRow")}
          >
            <Archive size={12} className="shrink-0 text-muted" aria-hidden />
            <span className="truncate">{row.subject}</span>
          </span>
        ) : (
          <span className={row.parents.length > 1 ? "text-muted" : "text-fg"}>
            {row.subject}
          </span>
        )}
      </div>
      {columns.showAuthor ? (
        <div
          className={`shrink-0 truncate pr-3 text-muted ${props.faded ? "opacity-35" : ""}`}
          style={{ width: columns.author }}
        >
          {row.authorName}
        </div>
      ) : null}
      {columns.showDate ? (
        <div
          className={`shrink-0 truncate pr-3 text-muted ${props.faded ? "opacity-35" : ""}`}
          style={{ width: columns.date }}
        >
          {wip || row.kind === "worktree"
            ? ""
            : props.formatDate(row.committerTime)}
        </div>
      ) : null}
      {columns.showSha ? (
        <div
          className={`shrink-0 pr-3 font-mono text-[0.9em] text-muted ${props.faded ? "opacity-35" : ""}`}
          style={{ width: columns.sha }}
        >
          {wip || row.kind === "worktree" ? "" : shortOid(row.oid)}
        </div>
      ) : null}
    </div>
  );
});

/** Columns whose width can be dragged; the message column takes the rest. */
type ColumnKey = "refs" | "graph" | "author" | "date" | "sha";

interface Boundary {
  key: ColumnKey;
  /** Position in pixels from the left of the graph area. */
  x: number;
  /** +1: the column left of the boundary grows when dragged right; −1: the one right of it shrinks. */
  direction: 1 | -1;
  width: number;
}

/**
 * Invisible strips over the boundaries between columns, through the header
 * and all rows. Dragging one resizes the column next to it; a double click
 * restores its default width.
 */
function ColumnBoundaries({
  boundaries,
  onPreview,
  onCommit,
  onReset,
}: {
  boundaries: Boundary[];
  onPreview: (key: ColumnKey, width: number) => void;
  onCommit: (key: ColumnKey, width: number) => void;
  onReset: (key: ColumnKey) => void;
}) {
  const { t } = useTranslation();
  const start =
    (boundary: Boundary) => (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const endSelection = beginDrag("col-resize");
      const startX = event.clientX;
      let current = boundary.width;
      const move = (e: globalThis.PointerEvent) => {
        current = Math.max(
          1,
          Math.round(
            boundary.width + (e.clientX - startX) * boundary.direction,
          ),
        );
        onPreview(boundary.key, current);
      };
      const end = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        endSelection();
        onCommit(boundary.key, current);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    };
  return (
    <>
      {boundaries.map((boundary) => (
        <div
          key={boundary.key}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("graph.resizeColumn")}
          title={t("graph.resizeColumn")}
          className="group/handle absolute inset-y-0 z-30 flex w-[7px] cursor-col-resize justify-center"
          style={{ left: boundary.x - 3 }}
          onPointerDown={start(boundary)}
          onDoubleClick={() => {
            onReset(boundary.key);
          }}
        >
          <span className="h-full w-px bg-transparent group-hover/handle:bg-accent/70" />
        </div>
      ))}
    </>
  );
}

function Header({ columns }: { columns: Columns }) {
  const { t } = useTranslation();
  const cell = "shrink-0 truncate pr-3";
  return (
    <div
      className="relative flex h-7 shrink-0 select-none items-center overflow-hidden border-b border-subtle bg-surface font-semibold uppercase tracking-wide text-muted"
      style={{ fontSize: Math.round(columns.font * 0.85) }}
    >
      <div className={`${cell} px-2`} style={{ width: columns.refs }}>
        {t("graph.columns.refs")}
      </div>
      <div className={cell} style={{ width: columns.graph }}>
        {t("graph.columns.graph")}
      </div>
      <div
        className={`min-w-0 flex-1 truncate pr-3 ${columns.band ? "pl-2" : ""}`}
      >
        {t("graph.columns.message")}
      </div>
      {columns.showAuthor ? (
        <div className={cell} style={{ width: columns.author }}>
          {t("graph.columns.author")}
        </div>
      ) : null}
      {columns.showDate ? (
        <div className={cell} style={{ width: columns.date }}>
          {t("graph.columns.date")}
        </div>
      ) : null}
      {columns.showSha ? (
        <div className={cell} style={{ width: columns.sha }}>
          SHA
        </div>
      ) : null}
    </div>
  );
}

/** Saves the patch of a commit where the user chooses (COMMIT-13). */
async function savePatch(path: string, row: GraphRow) {
  const slug = row.subject
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
  try {
    const saved = await ipc.patchSave(
      path,
      row.oid,
      `${shortOid(row.oid)}-${slug || "commit"}.patch`,
      i18n.t("graph.patchTitle"),
    );
    if (saved) notifySuccess(i18n.t("graph.patchSaved", { file: saved }));
  } catch (error) {
    reportError(toAppError(error), i18n.t("graph.patchFailed"));
  }
}

/** The commit graph of one repository: virtualised rows over a canvas (RENDER-1..5). */
export function GraphView({
  tab,
  changes,
}: {
  tab: RepoTab;
  changes: Changes | null;
}) {
  const { t, i18n } = useTranslation();
  const view = useGraph((state) => state.graphs[tab.path]);
  const ensure = useGraph((state) => state.ensure);
  const select = useGraph((state) => state.select);
  const {
    graphStyle,
    graphColumnWidth,
    graphColumns,
    graphZoom: zoom,
    graphShowAuthor,
    graphShowDate,
    graphShowSha,
    graphAvatars,
    theme,
    update,
  } = useSettings();
  const scaled = (value: number) => Math.round(value * zoom);
  const rowHeight = scaled(GRAPH_ROW_HEIGHT[graphStyle]);
  const laneWidth = Math.round(
    laneWidthFor(GRAPH_ROW_HEIGHT[graphStyle], graphStyle) * zoom,
  );
  const darkPalette = useSettings((state) => state.darkPalette);
  const colors =
    theme === "dark" && darkPalette === "soft"
      ? LANE_COLORS.darkSoft
      : LANE_COLORS[theme];

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(600);
  const [areaWidth, setAreaWidth] = useState(1000);
  /** Width of the column being dragged, in pixels at the current zoom. */
  const [preview, setPreview] = useState<{
    key: ColumnKey;
    width: number;
  } | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    row: GraphRow;
    /** Set when a branch or tag label was right-clicked. */
    ref?: string;
  } | null>(null);
  const frame = useRef<number | null>(null);

  // One render per animation frame while scrolling, not one per scroll event.
  const onScroll = useCallback(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (scrollRef.current) setScrollTop(scrollRef.current.scrollTop);
    });
  }, []);
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setViewport(element.clientHeight);
      setAreaWidth(element.clientWidth);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [view?.status]);

  const total = view ? (view.done ? view.loaded : view.loaded + TAIL) : 0;
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const last = Math.min(
    total,
    Math.ceil((scrollTop + viewport) / rowHeight) + OVERSCAN,
  );
  // The graph column fits its lanes, but leaves room for the other columns;
  // a width chosen by dragging the header edge wins.
  const gutter = graphStyle === "full" ? scaled(FULL_GUTTER) : 0;
  const needed = graphWidth(view?.width ?? 1, laneWidth) + gutter;
  const sized = (key: Exclude<ColumnKey, "graph">) =>
    preview?.key === key ? preview.width : scaled(graphColumns[key]);
  const widths = {
    refs: sized("refs"),
    author: sized("author"),
    date: sized("date"),
    sha: sized("sha"),
    font: Math.round(BASE.font * zoom * 10) / 10,
  };
  // In a narrow window the least needed columns give way to the messages.
  const shown = { author: graphShowAuthor, date: graphShowDate, sha: graphShowSha };
  const widthOfShown = () =>
    widths.refs +
    (shown.author ? widths.author : 0) +
    (shown.date ? widths.date : 0) +
    (shown.sha ? widths.sha : 0);
  for (const key of ["sha", "date", "author"] as const)
    if (
      areaWidth > 0 &&
      areaWidth - widthOfShown() - Math.min(needed, AUTO_GRAPH_MIN) <
        MESSAGE_FIT
    )
      shown[key] = false;
  const { author: showAuthor, date: showDate, sha: showSha } = shown;
  const fixedColumns = widthOfShown();
  const roomLeft = Math.max(
    GRAPH_COLUMN_LIMITS.min,
    areaWidth - fixedColumns - MESSAGE_MIN,
  );
  const chosen =
    preview?.key === "graph"
      ? preview.width
      : graphColumnWidth === null
        ? null
        : scaled(graphColumnWidth);
  const graphColumn =
    chosen !== null
      ? // A width chosen by hand only has to leave a little room for messages.
        Math.max(
          GRAPH_COLUMN_LIMITS.min,
          Math.min(chosen, areaWidth - fixedColumns - 80),
        )
      : Math.min(
          needed,
          Math.max(
            AUTO_GRAPH_MIN,
            Math.min(Math.round(areaWidth * AUTO_GRAPH_SHARE), roomLeft),
          ),
        );
  const band = graphStyle === "full";
  // Stable between scroll events, so memoised rows do not re-render.
  const { refs, author, date, sha, font } = widths;
  const columns: Columns = useMemo(
    () => ({
      refs,
      author,
      date,
      sha,
      font,
      graph: graphColumn,
      band,
      showAuthor,
      showDate,
      showSha,
    }),
    [
      refs,
      author,
      date,
      sha,
      font,
      graphColumn,
      band,
      showAuthor,
      showDate,
      showSha,
    ],
  );
  // Boundaries left of the message resize the column on their left, those
  // right of it the column on their right; the message takes what is left.
  const boundaries: Boundary[] = [
    { key: "refs", x: columns.refs, direction: 1, width: columns.refs },
    {
      key: "graph",
      x: columns.refs + columns.graph,
      direction: 1,
      width: columns.graph,
    },
  ];
  let right = areaWidth;
  for (const key of ["sha", "date", "author"] as const) {
    if (!shown[key]) continue;
    right -= columns[key];
    boundaries.push({ key, x: right, direction: -1, width: columns[key] });
  }
  const limitsOf = (key: ColumnKey) =>
    key === "graph" ? GRAPH_COLUMN_LIMITS : TEXT_COLUMN_LIMITS;
  /** A dragged width in pixels at the current zoom, back to the stored 100 % value. */
  const toStored = (key: ColumnKey, width: number) => {
    const { min, max } = limitsOf(key);
    return Math.round(Math.min(max, Math.max(min, width / zoom)));
  };
  const onPreviewColumn = (key: ColumnKey, width: number) => {
    setPreview({ key, width: scaled(toStored(key, width)) });
  };
  const onCommitColumn = (key: ColumnKey, width: number) => {
    setPreview(null);
    if (key === "graph") update({ graphColumnWidth: toStored(key, width) });
    else
      update({
        graphColumns: { ...graphColumns, [key]: toStored(key, width) },
      });
  };
  const onResetColumn = (key: ColumnKey) => {
    setPreview(null);
    if (key === "graph") update({ graphColumnWidth: null });
    else
      update({
        graphColumns: { ...graphColumns, [key]: DEFAULT_GRAPH_COLUMNS[key] },
      });
  };
  const selectedIndex = view?.selected?.index ?? null;
  // A chosen branch keeps its line bright; the other rows fade like rows a
  // filter leaves out.
  const focus = view?.focus ?? null;
  const loadedPages = view?.pages;
  const focusLine = useMemo(
    () =>
      focus && loadedPages
        ? branchLine(loadedPages, focus)
        : null,
    [focus, loadedPages],
  );
  const highlighted = view?.highlight?.trace ?? null;
  const trace = useMemo(
    () => (highlighted ? traceView(highlighted) : null),
    [highlighted],
  );
  // Only the text of other rows fades; the graph and the labels stay.
  const faded = useCallback(
    (row: GraphRow | undefined): boolean =>
      trace === null &&
      focusLine !== null &&
      row !== undefined &&
      !(row.kind === "commit" && focusLine.has(row.oid)),
    [focusLine, trace],
  );
  const avatarAccount = useAvatarAccount(tab.path);
  const avatarsVersion = useAuthorAvatarsVersion();
  const multiList = view?.multi;
  const multi = useMemo(() => new Set(multiList ?? []), [multiList]);
  const wipMessage = useCommitDrafts(
    (state) => state.drafts[tab.path]?.summary.trim() || null,
  );
  const conflictNotice = useRepoState((state) => {
    const snapshot = state.repos[tab.path]?.snapshot;
    if (!snapshot?.changes?.conflicted) return null;
    const operation = snapshot.info.operation;
    const branch =
      operation?.kind === "rebase" && operation.branch
        ? operation.branch
        : snapshot.head.kind === "detached"
          ? "HEAD"
          : snapshot.head.name;
    // Conflicts without an operation come from applying a stash (also the
    // automatic one after a merge or rebase).
    const kind = snapshot.info.operation?.kind ?? "stash";
    return t(`operations.conflictNotice.${kind}`, { branch });
  });
  const info = view?.info;
  const worktrees = useRepoState((state) => state.repos[tab.path]?.worktrees);
  const hostedRemoteList = useHosting((state) => state.repos[tab.path]?.remotes);
  const hostingLink = useHosting((state) => state.repos[tab.path]?.link ?? null);
  const openRequests = useMergeRequests((state) => state.open[tab.path]);
  const linkedProject = hostingLink
    ? `${String(hostingLink.accountId)}:${hostingLink.project.id}`
    : null;
  // Read again when branches move (a push, a fetch) or the project changes.
  const refsFingerprint = view?.info?.fingerprint;
  useEffect(() => {
    if (linkedProject)
      void useMergeRequests
        .getState()
        .loadOpen(tab.path, `${linkedProject} ${refsFingerprint ?? ""}`);
  }, [linkedProject, refsFingerprint, tab.path]);
  const branchRequests = useMemo<BranchRequests>(
    () => ({
      path: tab.path,
      remote: hostingLink?.remote ?? null,
      byBranch: requestsByBranch(openRequests),
    }),
    [tab.path, hostingLink?.remote, openRequests],
  );
  const hostedRemotes = useMemo(
    () =>
      new Map(
        (hostedRemoteList ?? []).map((remote) => [remote.name, remote.provider]),
      ),
    [hostedRemoteList],
  );
  const inWorktrees = useMemo(
    () => branchesInOtherWorktrees(worktrees),
    [worktrees],
  );
  const labels = useMemo(
    () => labelsByCommit(info, inWorktrees),
    [info, inWorktrees],
  );
  const labelledOids = useMemo(() => new Set(labels.keys()), [labels]);
  // The checked-out commit among the loaded rows, and the colour of the line
  // joining it to the uncommitted-changes row.
  const headOid = info && info.head.kind !== "unborn" ? info.head.oid : null;
  const pages = view?.pages;
  const {
    headIndex: loadedHead,
    wipColor,
    wipEnd,
  } = useMemo(() => headLink(pages, headOid), [pages, headOid]);
  // When HEAD's page is not loaded, its row is asked of the backend, so the
  // line from the uncommitted changes is dashed before HEAD is scrolled to.
  const session = view?.session ?? null;
  const [locatedHead, setLocatedHead] = useState<{
    session: number;
    oid: string;
    index: number | null;
  } | null>(null);
  useEffect(() => {
    if (session === null || headOid === null || wipColor === null) return;
    if (locatedHead?.session === session && locatedHead.oid === headOid)
      return;
    let live = true;
    ipc
      .graphLocate(session, headOid)
      .then((index) => {
        if (live) setLocatedHead({ session, oid: headOid, index });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [session, headOid, wipColor, locatedHead]);
  const headIndex =
    loadedHead ??
    (locatedHead?.session === session && locatedHead.oid === headOid
      ? locatedHead.index
      : null);
  // The checked-out branch's line is drawn thicker (its colour is unique).
  const headColor =
    headIndex !== null && view
      ? (graphRow(view, headIndex)?.color ?? null)
      : null;
  const refsByName = useMemo(
    () =>
      new Map(
        (info?.refs ?? []).map((ref) => [
          ref.fullName,
          {
            key: ref.fullName,
            text: shownName(ref),
            kind: ref.kind,
            current: ref.isHead,
            title: ref.fullName,
            remotes: ref.kind === "remote" ? [ref.remote ?? ""] : [],
            worktree:
              ref.kind === "local" ? (inWorktrees.get(ref.name) ?? null) : null,
          } satisfies Label,
        ]),
      ),
    [info, inWorktrees],
  );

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
    const rows = Array.from({ length: last - first }, (_, k) =>
      graphRow(view, first + k),
    );
    const style = getComputedStyle(document.documentElement);
    drawGraph(ctx, rows, first, {
      style: graphStyle,
      rowHeight,
      laneWidth,
      colors,
      background: style.getPropertyValue("--gm-canvas").trim() || "#000",
      shade: {
        color: style.getPropertyValue("--graph-shade").trim() || "0, 0, 0",
        strength: Number(style.getPropertyValue("--graph-shade-strength")),
      },
      ring: style.getPropertyValue("--gm-text").trim() || "#fff",
      selectedIndex,
      chosen: multi.size > 1 ? (row) => multi.has(rowKey(row)) : undefined,
      avatars: graphAvatars,
      picture:
        avatarAccount === null
          ? undefined
          : (row) => authorImage(avatarAccount, row.authorEmail),
      pixelRatio: ratio,
      width: columns.graph,
      gutter,
      headIndex,
      wipColor,
      wipEnd,
      headColor,
      conflict: conflictNotice !== null,
      labelled: labelledOids,
      trace,
    });
  }, [
    view,
    first,
    last,
    rowHeight,
    laneWidth,
    colors,
    columns.graph,
    selectedIndex,
    multi,
    theme,
    graphAvatars,
    avatarAccount,
    avatarsVersion,
    graphStyle,
    gutter,
    headIndex,
    wipColor,
    wipEnd,
    headColor,
    conflictNotice,
    labelledOids,
    trace,
  ]);

  // The author under the pointer when it rests on a commit's node.
  const [nodeTip, setNodeTip] = useState<{
    key: string;
    text: string;
    left: number;
    top: number;
  } | null>(null);
  const clearNodeTip = useCallback(() => {
    setNodeTip(null);
  }, []);
  const onNodeHover = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const box = event.currentTarget.getBoundingClientRect();
      const y = event.clientY - box.top;
      const x = event.clientX - box.left - columns.refs;
      const index = Math.floor(y / rowHeight);
      const row = view ? graphRow(view, index) : undefined;
      const hit =
        row && (row.kind === "commit" || row.kind === "stash")
          ? (() => {
              const node = nodeShape(row, {
                style: graphStyle,
                rowHeight,
                laneWidth,
                width: columns.graph,
                gutter,
              });
              const dy = y - (index * rowHeight + rowHeight / 2);
              const dx = x - node.x;
              return dx * dx + dy * dy <= (node.radius + 2) ** 2
                ? { row, node }
                : null;
            })()
          : null;
      if (!hit) {
        setNodeTip((tip) => (tip ? null : tip));
        return;
      }
      const key = `${String(index)}:${hit.row.oid}`;
      setNodeTip((tip) =>
        tip?.key === key
          ? tip
          : {
              key,
              text: hit.row.authorEmail
                ? `${hit.row.authorName} <${hit.row.authorEmail}>`
                : hit.row.authorName,
              left: box.left + columns.refs + hit.node.x,
              top: box.top + index * rowHeight + rowHeight / 2 - hit.node.radius,
            },
      );
    },
    [view, rowHeight, laneWidth, graphStyle, columns.refs, columns.graph, gutter],
  );

  // Keep the selection visible when it changes from elsewhere (keyboard, side panel, search).
  useEffect(() => {
    const element = scrollRef.current;
    if (selectedIndex === null || !element) return;
    const top = selectedIndex * rowHeight;
    if (
      top < element.scrollTop ||
      top + rowHeight > element.scrollTop + element.clientHeight
    ) {
      element.scrollTop = Math.max(0, top - element.clientHeight / 2);
    }
  }, [selectedIndex, rowHeight]);

  const onSelect = useCallback(
    (
      index: number,
      row: GraphRow,
      with_?: { toggle: boolean; range: boolean },
    ) => {
      const key = rowKey(row);
      // Ctrl adds or removes a row, Shift takes the rows in between, as in
      // the reference; stashes and other worktrees are chosen alone.
      const alone = row.kind === "stash" || row.kind === "worktree";
      if (with_?.range && !alone)
        useGraph.getState().selectRange(tab.path, key, index);
      else if (with_?.toggle && !alone)
        useGraph.getState().toggleSelect(tab.path, key, index);
      else select(tab.path, key, index);
    },
    [select, tab.path],
  );

  const onMenu = useCallback(
    (x: number, y: number, row: GraphRow) => {
      if (row.kind !== "workingTree" && row.kind !== "worktree")
        setMenu({ x, y, row });
    },
    [setMenu],
  );

  const onActivate = useCallback(
    (row: GraphRow) => {
      if (row.kind === "worktree") {
        void openRepository(row.subject);
        return;
      }
      if (row.kind !== "stash") return;
      const entry = useRepoState
        .getState()
        .repos[tab.path]?.stashes?.find((s) => s.oid === row.oid);
      if (entry) void stashActions.apply(tab.path, entry);
    },
    [tab.path],
  );

  /** The menu of a stash row: the same as in the refs panel. */
  const stashMenuItems = (row: GraphRow): MenuItem[] => {
    const entry = useRepoState
      .getState()
      .repos[tab.path]?.stashes?.find((s) => s.oid === row.oid);
    if (!entry) return [];
    return [
      {
        label: t("stash.menu.apply"),
        onSelect: () => void stashActions.apply(tab.path, entry),
      },
      {
        label: t("stash.menu.pop"),
        onSelect: () => void stashActions.pop(tab.path, entry),
      },
      {
        label: t("stash.menu.drop"),
        danger: true,
        separatorBefore: true,
        onSelect: () => {
          useStashDialogs.getState().open(tab.path, { kind: "drop", entry });
        },
      },
    ];
  };

  // Branch and tag labels act like the refs panel: double click, context menu.
  const [refMenu, setRefMenu] = useState<{
    x: number;
    y: number;
    info: RefInfo;
  } | null>(null);
  const refInfos = info?.refs;
  const labelActions = useMemo<LabelActions>(() => {
    const find = (fullName: string) =>
      refInfos?.find((ref) => ref.fullName === fullName);
    return {
      onChoose: (fullName) => {
        const ref = find(fullName);
        if (!ref) return;
        const graph = useGraph.getState();
        void graph.revealCommit(tab.path, ref.oid).then((found) => {
          if (found && ref.kind !== "tag")
            useGraph.getState().focusBranch(tab.path, ref.oid);
        });
      },
      onActivate: (fullName) => {
        const ref = find(fullName);
        if (ref) activateRef(tab.path, ref);
      },
      onMenu: (x, y, fullName) => {
        const ref = find(fullName);
        if (!ref) return;
        // A label opens the menu of its commit, with this branch or tag first.
        const row = findLoadedRow(
          useGraph.getState().graphs[tab.path]?.pages,
          ref.oid,
        );
        if (row) setMenu({ x, y, row, ref: ref.fullName });
        else setRefMenu({ x, y, info: ref });
      },
    };
  }, [refInfos, tab.path, setMenu]);

  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(dateLocale(i18n.language), {
        dateStyle: "short",
        timeStyle: "short",
      }),
    [i18n.language],
  );
  const formatDate = useCallback(
    (seconds: number) => formatter.format(seconds * 1000),
    [formatter],
  );

  if (!view || (view.status === "loading" && view.loaded === 0)) {
    return <p className="p-6 text-muted">{t("common.loading")}</p>;
  }
  if (view.status === "error") {
    return (
      <p role="alert" className="select-text p-6 text-danger">
        {t("graph.loadFailed")}{" "}
        {view.error
          ? `${t(`errors.${view.error.code}`)} ${view.error.detail ?? ""}`
          : ""}
      </p>
    );
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const pageRows = Math.max(1, Math.floor(viewport / rowHeight) - 1);
    const steps: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: pageRows,
      PageUp: -pageRows,
    };
    let target: number | null = null;
    if (event.key in steps)
      target = (selectedIndex ?? -1) + (steps[event.key] ?? 0);
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") {
      event.preventDefault();
      void useGraph.getState().revealEnd(tab.path);
      return;
    }
    if (target === null) return;
    event.preventDefault();
    const index = Math.min(Math.max(0, target), Math.max(0, view.loaded - 1));
    const row = graphRow(view, index);
    if (row) onSelect(index, row);
    else ensure(tab.path, index, index + 1);
  };

  /** Branch or tag actions added below the commit menu of a label. */
  const labelExtras = (fullName: string | undefined): MenuItem[] => {
    const ref = fullName
      ? info?.refs.find((r) => r.fullName === fullName)
      : undefined;
    return ref ? refExtraItems(tab.path, ref) : [];
  };

  /** The commits chosen together, newest first, loaded rows only. */
  const chosenRows = (): GraphRow[] => {
    const rows: GraphRow[] = [];
    for (const key of view.multi) {
      if (key === WORKING_TREE) continue;
      for (const page of view.pages.values()) {
        const found = page.find((r) => r.kind === "commit" && r.oid === key);
        if (found) {
          rows.push(found);
          break;
        }
      }
    }
    return rows;
  };

  /** The menu of several commits, as in the reference. */
  const multiMenuItems = (): MenuItem[] => {
    const rows = chosenRows();
    const count = rows.length;
    const busy = Boolean(
      useRepoState.getState().repos[tab.path]?.snapshot?.info.operation,
    );
    const headOid =
      info && info.head.kind !== "unborn" ? info.head.oid : null;
    // Squash and drop rewrite the checked-out branch: its own commits only.
    const onBranch =
      info?.head.kind === "branch" &&
      rows.every((row) => onHeadLine(view.pages, headOid, row.oid));
    return [
      {
        label: t("multi.menu.cherryPick", { count }),
        onSelect: busy
          ? undefined
          : () => {
              useCherryPickPrompt
                .getState()
                .ask(tab.path, rows.length, (commit) => {
                  void multiCommits.cherryPick(tab.path, rows, commit);
                });
            },
      },
      {
        label: t("multi.menu.squash", { count }),
        separatorBefore: true,
        onSelect:
          busy || !onBranch || count < 2 || !isUnbroken(rows)
            ? undefined
            : () => void multiCommits.squash(tab.path, rows),
      },
      {
        label: t("multi.menu.drop", { count }),
        danger: true,
        onSelect:
          busy || !onBranch || count === 0
            ? undefined
            : () => void multiCommits.drop(tab.path, rows),
      },
      {
        label: t("multi.menu.copyShas"),
        separatorBefore: true,
        onSelect: () => {
          staging.copyText(
            rows.map((r) => r.oid).join("\n"),
            t("graph.copied"),
          );
        },
      },
    ];
  };

  /** Highlights the commit's branch (GRAPH-15), or takes the highlight off it. */
  const highlightItem = (row: GraphRow, preferred?: string): MenuItem => {
    const graph = useGraph.getState();
    const index = trace ? findRowIndex(view.pages, row.oid) : null;
    const chosen = info?.refs.find((r) => r.fullName === preferred);
    const on = index !== null && trace?.commits.has(index);
    // A label of another branch on a highlighted commit highlights that one.
    const same =
      !chosen || chosen.kind === "tag" || shownName(chosen) === highlighted?.name;
    return on && same
      ? {
          label: t("graph.menu.unhighlightBranch"),
          separatorBefore: true,
          onSelect: () => void graph.highlightBranch(tab.path, null),
        }
      : {
          label: t("graph.menu.highlightBranch"),
          separatorBefore: true,
          // A flat list of matches has no lines to follow.
          onSelect: view.query.flat
            ? undefined
            : () =>
                void graph.highlightBranch(tab.path, {
                  oid: row.oid,
                  branch: preferred ?? null,
                }),
        };
  };

  /** The commit menu, as in the reference (REF-8). */
  const menuItems = (row: GraphRow, preferred?: string): MenuItem[] => {
    const label = `${shortOid(row.oid)} ${row.subject}`;
    const mergeCommit = row.parents.length > 1;
    const head = info?.head;
    const branch = head?.kind === "branch" ? head.name : null;
    const current = branch ?? "HEAD";
    const isHead =
      head !== undefined && head.kind !== "unborn" && head.oid === row.oid;
    const repo = useRepoState.getState().repos[tab.path];
    const busy = Boolean(repo?.snapshot?.info.operation);
    const order = { local: 0, remote: 1, tag: 2 } as const;
    const refs = (info?.refs ?? [])
      .filter((ref) => ref.oid === row.oid)
      .sort(
        (a, b) =>
          Number(a.isHead) - Number(b.isHead) || order[a.kind] - order[b.kind],
      );
    // The branch or tag the commit is known by; the commit itself otherwise.
    const primary =
      refs.find((ref) => ref.fullName === preferred) ??
      refs.find((ref) => !ref.isHead) ??
      null;
    const target = primary?.fullName ?? row.oid;
    const targetName = primary?.name ?? shortOid(row.oid);
    const when = (ok: boolean, action: () => void) =>
      ok && !busy ? action : undefined;
    const headOid = head && head.kind !== "unborn" ? head.oid : null;
    const pages = view.pages;
    // Only the branch's own commits can be dropped or moved.
    const own = row.kind === "commit" && onHeadLine(pages, headOid, row.oid);
    // The merge request item is about the commit's local branch, else the
    // checked-out one.
    const requestBranch =
      (primary?.kind === "local"
        ? primary.name
        : primary?.kind === "remote" && primary.remote
          ? primary.name.slice(primary.remote.length + 1)
          : null) ??
      refs.find((ref) => ref.kind === "local")?.name ??
      branch;
    // Parents of the commit's parent: moving a commit down swaps it with a
    // parent that is neither a merge nor the first commit.
    const grandparents = findLoadedRow(view.pages, row.parents[0] ?? "")
      ?.parents;

    // Web links use the remote of the branch, or origin, or the first remote.
    const remotes = repo?.remotes ?? [];
    const remoteName =
      primary?.remote ??
      primary?.upstream?.split("/")[0] ??
      remotes.find((r) => r.name === "origin")?.name ??
      remotes[0]?.name;
    const remote = remotes.find((r) => r.name === remoteName);
    const web = remote?.fetchUrl ? repositoryWebUrl(remote.fetchUrl) : null;
    const remoteBranch =
      primary?.kind === "remote" && primary.remote
        ? primary.name.slice(primary.remote.length + 1)
        : primary?.kind === "local"
          ? primary.name
          : null;

    const checkout: MenuItem[] = [
      ...refs
        .filter((ref) => ref.kind !== "tag" && !ref.isHead)
        .map((ref) => ({
          label:
            ref.kind === "remote"
              ? t("branches.menu.checkoutRemoteNamed", { name: ref.name })
              : t("branches.menu.checkoutNamed", { name: ref.name }),
          onSelect: when(true, () => {
            activateRef(tab.path, ref);
          }),
        })),
      {
        label: t("graph.menu.checkout"),
        onSelect: when(!isHead, () => {
          useBranchDialogs
            .getState()
            .open(tab.path, { kind: "detach", oid: row.oid });
        }),
      },
    ];

    const remove = (): (() => void) | undefined => {
      if (!primary) return undefined;
      if (primary.kind === "local") {
        return primary.isHead
          ? undefined
          : () => {
              useBranchDialogs.getState().open(tab.path, {
                kind: "delete",
                name: primary.name,
                force: false,
              });
            };
      }
      if (primary.kind === "remote" && primary.remote) {
        const owner = primary.remote;
        return () => {
          useSyncDialogs.getState().open(tab.path, {
            kind: "deleteRemoteBranch",
            remote: owner,
            branch: primary.name.slice(owner.length + 1),
          });
        };
      }
      return () => {
        useTagDialogs
          .getState()
          .open(tab.path, { kind: "delete", name: primary.name });
      };
    };

    // Oriented as in the reference: a local branch behind the checked-out one
    // is the one moved forward.
    const combined = combineItems(
      tab.path,
      {
        ref: target,
        label: targetName,
        oid: row.oid,
        localBranch:
          primary?.kind === "local" && !primary.isHead ? primary.name : null,
      },
      branch,
      headOid,
      pages,
      busy || row.kind !== "commit" || isHead,
    ).map((item, index) =>
      index === 0 ? { ...item, separatorBefore: false } : item,
    );
    const items: MenuItem[] = [
      ...combined,
      {
        label: t("graph.menu.checkoutMenu"),
        separatorBefore: true,
        children: checkout,
      },
      highlightItem(row, preferred),
      {
        label: t("graph.menu.createBranch"),
        separatorBefore: true,
        onSelect: () => {
          useBranchDialogs.getState().open(tab.path, {
            kind: "create",
            start: row.oid,
            startLabel: shortOid(row.oid),
          });
        },
      },
      {
        label: t("graph.menu.cherryPick"),
        onSelect: when(
          !isHead,
          () => {
            useCherryPickPrompt.getState().ask(tab.path, 1, (commit) => {
              void operationActions.cherryPick(
                tab.path,
                row.oid,
                label,
                mergeCommit,
                commit,
              );
            });
          },
        ),
      },
      {
        label: t("graph.menu.reset", { branch: current }),
        children: busy
          ? undefined
          : (["soft", "mixed", "hard"] as const).map((mode) => ({
              label: t(`operations.resetModes.${mode}`),
              danger: mode === "hard",
              onSelect: () => {
                useOperationDialogs.getState().open(tab.path, {
                  kind: "reset",
                  oid: row.oid,
                  label,
                  mode,
                  branch,
                });
              },
            })),
      },
      {
        label: t("graph.menu.interactiveRebase", { branch: current }),
        onSelect: when(
          own && branch !== null && !isHead,
          () => {
            useOperationDialogs.getState().open(tab.path, {
              kind: "interactive",
              base: row.oid,
              label: shortOid(row.oid),
              branch: current,
            });
          },
        ),
      },
      {
        label: t("graph.menu.reword"),
        // HEAD is amended; an older commit of the branch is rewritten by a rebase.
        onSelect: when(own, () => {
          useOperationDialogs
            .getState()
            .open(tab.path, { kind: "reword", oid: row.oid, label });
        }),
      },
      {
        label: t("graph.menu.drop"),
        onSelect: when(
          own && branch !== null && !mergeCommit,
          () => void multiCommits.drop(tab.path, [row]),
        ),
      },
      {
        label: t("graph.menu.moveUp"),
        onSelect: when(
          own && branch !== null && !isHead && !mergeCommit,
          () => void multiCommits.move(tab.path, row, "up"),
        ),
      },
      {
        label: t("graph.menu.moveDown"),
        onSelect: when(
          own &&
            branch !== null &&
            !mergeCommit &&
            grandparents?.length === 1,
          () => void multiCommits.move(tab.path, row, "down", grandparents?.[0]),
        ),
      },
      {
        label: t("graph.menu.revert"),
        onSelect: when(
          true,
          () =>
            void operationActions.revert(tab.path, row.oid, label, mergeCommit),
        ),
      },
      mergeRequestItem(tab.path, requestBranch, branch),
    ];
    if (primary) {
      items.push({
        label: t("graph.menu.deleteRef", { name: primary.name }),
        danger: true,
        separatorBefore: true,
        onSelect: remove(),
      });
    }
    items.push(
      ...(primary
        ? [
            {
              label: t(
                primary.kind === "tag"
                  ? "tags.menu.copyName"
                  : "graph.menu.copyBranchName",
              ),
              separatorBefore: true,
              onSelect: () => {
                staging.copyText(primary.name, t("graph.copied"));
              },
            },
          ]
        : []),
      {
        label: t("graph.menu.copySha"),
        separatorBefore: !primary,
        onSelect: () => {
          staging.copyText(row.oid, t("details.copied"));
        },
      },
      {
        label: t("graph.menu.copyMessage"),
        onSelect: () => {
          staging.copyText(row.subject, t("graph.copied"));
        },
      },
    );
    if (web && remoteBranch && remoteName) {
      items.push({
        label: t("graph.menu.copyBranchLink", {
          name: `${remoteName}/${remoteBranch}`,
        }),
        onSelect: () => {
          staging.copyText(branchWebUrl(web, remoteBranch), t("graph.copied"));
        },
      });
    }
    if (web && remoteName) {
      items.push({
        label: t("graph.menu.copyCommitLink", { remote: remoteName }),
        onSelect: () => {
          staging.copyText(commitWebUrl(web, row.oid), t("graph.copied"));
        },
      });
    }
    items.push(
      {
        label: t("graph.menu.createPatch"),
        onSelect: () => void savePatch(tab.path, row),
      },
      // Tasks named in the title or in the branches here: open in the tracker.
      ...taskMenuItems(
        row.subject,
        ...refs.filter((ref) => ref.kind !== "tag").map((ref) => ref.name),
      ),
      {
        label: t("graph.menu.compareWorkingTree"),
        separatorBefore: true,
        onSelect: () => {
          useCompare.getState().open(tab.path, {
            base: row.oid,
            baseLabel: shortOid(row.oid),
            target: null,
            targetLabel: "",
          });
        },
      },
      {
        label: t("compare.menu.withCurrent", { name: current }),
        onSelect: isHead
          ? undefined
          : () => {
              compareWithHead(tab.path, row.oid, shortOid(row.oid), {
                name: branch,
              });
            },
      },
      {
        label: t("graph.menu.createTag"),
        separatorBefore: true,
        onSelect: () => {
          useTagDialogs.getState().open(tab.path, {
            kind: "create",
            target: row.oid,
            targetLabel: label,
          });
        },
      },
    );
    return items;
  };

  const unlit = (index: number) => trace !== null && !litRow(trace, index);
  const rows = [];
  for (let index = first; index < last; index++) {
    const row = graphRow(view, index);
    rows.push(
      <Row
        key={index}
        row={row}
        faded={unlit(index) || faded(row)}
        unlit={unlit(index)}
        mark={trace?.marks.get(index)}
        index={index}
        top={index * rowHeight}
        height={rowHeight}
        selected={
          index === selectedIndex ||
          (multi.size > 1 && row !== undefined && multi.has(rowKey(row)))
        }
        head={index === headIndex}
        notice={conflictNotice}
        wipMessage={wipMessage}
        labels={row ? labels.get(row.oid) : undefined}
        hint={row?.lineRef ? refsByName.get(row.lineRef) : undefined}
        colors={colors}
        columns={columns}
        changes={changes}
        worktree={
          row?.kind === "worktree"
            ? worktrees?.find((w) => w.path === row.subject)
            : undefined
        }
        formatDate={formatDate}
        onSelect={onSelect}
        onMenu={onMenu}
        onActivate={onActivate}
        labelActions={labelActions}
      />,
    );
  }

  return (
    <HostedRemotes.Provider value={hostedRemotes}>
    <BranchRequestsContext.Provider value={branchRequests}>
      <div className="flex h-full flex-col">
        <GraphFilters key={tab.path} path={tab.path} view={view} />
        {highlighted ? (
          <TraceBar
            path={tab.path}
            trace={highlighted}
            selected={selectedIndex}
          />
        ) : null}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <Header columns={columns} />
          <div
            ref={scrollRef}
            role="grid"
            aria-label={t("graph.title")}
            aria-rowcount={view.done ? view.loaded : -1}
            tabIndex={0}
            className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden focus:outline-none"
            onScroll={onScroll}
            onKeyDown={onKeyDown}
          >
            <div
              className="relative"
              style={{ height: total * rowHeight }}
              onMouseMove={onNodeHover}
              onMouseLeave={clearNodeTip}
              onWheel={clearNodeTip}
            >
              {rows}
              <canvas
                ref={canvasRef}
                aria-hidden
                className="pointer-events-none absolute z-10"
                style={{
                  top: first * rowHeight,
                  left: columns.refs,
                  width: columns.graph,
                  height: (last - first) * rowHeight,
                }}
              />
            </div>
            {view.done && view.loaded === 0 ? (
              <p className="p-6 text-center text-muted">{t("graph.empty")}</p>
            ) : null}
          </div>
          <ColumnBoundaries
            boundaries={boundaries}
            onPreview={onPreviewColumn}
            onCommit={onCommitColumn}
            onReset={onResetColumn}
          />
        </div>
        {nodeTip
          ? createPortal(
              <div
                role="tooltip"
                className="pointer-events-none fixed z-[60] -translate-x-1/2 -translate-y-full whitespace-pre rounded border border-subtle bg-raised px-2 py-1 text-[11px] leading-snug text-fg shadow-xl"
                style={{ left: nodeTip.left, top: nodeTip.top - 6 }}
              >
                {nodeTip.text}
              </div>,
              document.body,
            )
          : null}
        {refMenu ? (
          <ContextMenu
            x={refMenu.x}
            y={refMenu.y}
            items={refMenuItems(tab.path, refMenu.info)}
            onClose={() => {
              setRefMenu(null);
            }}
          />
        ) : null}
        {menu ? (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            items={
              menu.row.kind === "stash"
                ? stashMenuItems(menu.row)
                : multi.size > 1 && multi.has(menu.row.oid)
                  ? multiMenuItems()
                  : [...menuItems(menu.row, menu.ref), ...labelExtras(menu.ref)]
            }
            onClose={() => {
              setMenu(null);
            }}
          />
        ) : null}
      </div>
    </BranchRequestsContext.Provider>
    </HostedRemotes.Provider>
  );
}
