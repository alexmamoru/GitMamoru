import { create } from "zustand";

import { ensureCommitGraph } from "../app/commitGraph";
import { ipc, toAppError } from "../services/ipc";
import { reportError } from "./notifications";
import type { AppError } from "../types/generated/AppError";
import type { BranchTrace } from "../types/generated/BranchTrace";
import type { CommitFilter } from "../types/generated/CommitFilter";
import type { GraphInfo } from "../types/generated/GraphInfo";
import type { GraphQuery } from "../types/generated/GraphQuery";
import type { GraphRow } from "../types/generated/GraphRow";

/** Rows fetched per request. */
export const PAGE_SIZE = 300;
/**
 * Pages kept in the webview. Pages far from the one just loaded are dropped;
 * the backend keeps every row, so scrolling back re-fetches them quickly.
 */
export const MAX_PAGES = 40;

/** Selection key of the working-tree row; commits are selected by id. */
export const WORKING_TREE = "working-tree";

/** Selection keys of other worktrees' uncommitted-changes rows: prefix + folder. */
export const WORKTREE_KEY = "worktree:";

/** Selection key of a row. */
export function rowKey(row: GraphRow): string {
  if (row.kind === "workingTree") return WORKING_TREE;
  if (row.kind === "worktree") return WORKTREE_KEY + row.subject;
  return row.oid;
}

export interface GraphView {
  /** Backend session; answers for an older session are dropped. */
  session: number | null;
  status: "loading" | "ready" | "error";
  error: AppError | null;
  info: GraphInfo | null;
  query: GraphQuery;
  /** Loaded pages of rows by page number; see `graphRow`. */
  pages: ReadonlyMap<number, readonly GraphRow[]>;
  loaded: number;
  done: boolean;
  /** Widest row so far, in lanes. */
  width: number;
  selected: { key: string; index: number | null } | null;
  /**
   * Rows chosen together with Ctrl or Shift, in graph order (newest first);
   * empty for a single selection.
   */
  multi: readonly string[];
  /**
   * The tip of the branch chosen in a label or the refs panel: the commits of
   * its line stay bright, the others are faded, as in the reference.
   */
  focus: string | null;
  /**
   * The highlighted branch (GRAPH-15): what was asked for, to ask again when
   * the history changes, and the answer, whose rows are those of `session`.
   */
  highlight: { of: BranchOf; trace: BranchTrace } | null;
}

/** A commit of a branch, and the branch's full name when it was chosen. */
export interface BranchOf {
  oid: string;
  branch: string | null;
}

/**
 * Commits of a branch's line: from its tip down its first parents while they
 * stay in the tip's lane (the line drawn for the branch), up to where it
 * leaves another line. Only loaded rows are known.
 */
export function branchLine(
  pages: GraphView["pages"],
  tip: string,
): Set<string> {
  const byOid = new Map<string, GraphRow>();
  for (const rows of pages.values())
    for (const row of rows) if (row.kind === "commit") byOid.set(row.oid, row);
  const line = new Set<string>();
  let row = byOid.get(tip);
  const lane = row?.lane;
  while (row && row.lane === lane && !line.has(row.oid)) {
    line.add(row.oid);
    const parent = row.parents[0];
    row = parent === undefined ? undefined : byOid.get(parent);
  }
  return line;
}

function commitsByOid(pages: GraphView["pages"]): Map<string, GraphRow> {
  const byOid = new Map<string, GraphRow>();
  for (const rows of pages.values())
    for (const row of rows) if (row.kind === "commit") byOid.set(row.oid, row);
  return byOid;
}

/**
 * Whether `oid` is on the checked-out branch's own line: reached from HEAD by
 * first parents with no merge in between (what an interactive rebase of the
 * branch can reorder or drop). Only loaded rows are known.
 */
export function onHeadLine(
  pages: GraphView["pages"],
  head: string | null,
  oid: string,
): boolean {
  if (!head) return false;
  const byOid = commitsByOid(pages);
  let row = byOid.get(head);
  while (row) {
    if (row.oid === oid) return true;
    if (row.parents.length !== 1) return false;
    row = byOid.get(row.parents[0] ?? "");
  }
  return false;
}

/**
 * Whether `ancestor` is reached from `descendant` through parents, among the
 * loaded rows. Unknown (not loaded) counts as no.
 */
export function isAncestorOf(
  pages: GraphView["pages"],
  ancestor: string,
  descendant: string,
): boolean {
  const byOid = commitsByOid(pages);
  const seen = new Set<string>();
  const queue = [descendant];
  while (queue.length > 0) {
    const oid = queue.pop() ?? "";
    if (oid === ancestor) return true;
    if (seen.has(oid)) continue;
    seen.add(oid);
    for (const parent of byOid.get(oid)?.parents ?? []) queue.push(parent);
  }
  return false;
}

/** Keys of the loaded rows between two indexes, both included, in graph order. */
export function rowsBetween(view: GraphView, a: number, b: number): string[] {
  const top = Math.min(a, b);
  const bottom = Math.max(a, b);
  const byOid = new Map<string, number>();
  for (let index = top; index <= bottom; index++) {
    const row = graphRow(view, index);
    if (row?.kind === "commit") byOid.set(row.oid, index);
  }
  const first = graphRow(view, top);
  const last = graphRow(view, bottom);
  if (!first || !last) return [];
  // As in the reference, only the line of the newer row is taken: its
  // first parents down to the older row. Commits of other branches that sit
  // in between are left out.
  const keys: string[] = [];
  let index: number | undefined = top;
  while (index !== undefined) {
    const row = graphRow(view, index);
    if (!row || row.kind === "stash" || row.kind === "worktree") break;
    keys.push(rowKey(row));
    const parent = row.parents[0];
    index = parent === undefined ? undefined : byOid.get(parent);
  }
  // Both ends are taken: the older one even when it is off that line.
  if (last.kind !== "stash" && last.kind !== "worktree") {
    const lastKey = rowKey(last);
    if (!keys.includes(lastKey)) keys.push(lastKey);
  }
  return keys;
}

/** Index of a loaded row by key; far down when not loaded. */
function findIndex(view: GraphView, key: string): number {
  for (const [page, rows] of view.pages) {
    const at = rows.findIndex((r) => rowKey(r) === key);
    if (at >= 0) return page * PAGE_SIZE + at;
  }
  return Number.MAX_SAFE_INTEGER;
}

/** Row `index` if its page is loaded. */
export function graphRow(view: GraphView, index: number): GraphRow | undefined {
  return view.pages.get(Math.floor(index / PAGE_SIZE))?.[index % PAGE_SIZE];
}

/** Adds a page and drops the pages farthest from it beyond `MAX_PAGES`. */
export function withPage(
  pages: ReadonlyMap<number, readonly GraphRow[]>,
  page: number,
  rows: readonly GraphRow[],
): Map<number, readonly GraphRow[]> {
  const next = new Map(pages);
  next.set(page, rows);
  if (next.size > MAX_PAGES) {
    const farthest = [...next.keys()].sort(
      (a, b) => Math.abs(b - page) - Math.abs(a - page),
    );
    for (const key of farthest.slice(0, next.size - MAX_PAGES))
      next.delete(key);
  }
  return next;
}

export const EMPTY_FILTER: CommitFilter = {
  author: null,
  text: null,
  since: null,
  until: null,
  path: null,
  kind: null,
};

export function defaultQuery(workingTree: boolean): GraphQuery {
  return { refs: null, filter: EMPTY_FILTER, flat: false, workingTree };
}

function emptyView(query: GraphQuery): GraphView {
  return {
    session: null,
    status: "loading",
    error: null,
    info: null,
    query,
    pages: new Map(),
    loaded: 0,
    done: false,
    width: 1,
    selected: null,
    multi: [],
    focus: null,
    highlight: null,
  };
}

interface GraphStore {
  graphs: Record<string, GraphView | undefined>;
  /** (Re)loads the graph of a repository with `query`; keeps the selection. */
  open: (path: string, query: GraphQuery) => Promise<void>;
  /** Makes sure rows `start..end` are loaded or being loaded. */
  ensure: (path: string, start: number, end: number) => void;
  select: (path: string, key: string, index: number | null) => void;
  /** Keeps the commits of the branch whose tip is `tip` bright, the rest faded. */
  focusBranch: (path: string, tip: string | null) => void;
  /** Highlights the branch of a commit, or nothing with `null`. */
  highlightBranch: (path: string, of: BranchOf | null) => Promise<void>;
  /** Ctrl+click: adds a row to the selection or takes it out. */
  toggleSelect: (path: string, key: string, index: number) => void;
  /** Shift+click: the rows from the selected one to this one. */
  selectRange: (path: string, key: string, index: number) => void;
  /** Back to a single selection, e.g. after the chosen commits were rewritten. */
  clearMulti: (path: string) => void;
  /** Row index of a commit, loading history as needed; `null` when not in the graph. */
  locate: (path: string, oid: string) => Promise<number | null>;
  /** Selects the next or previous commit matching the filter. Returns whether one was found. */
  revealMatch: (path: string, forward: boolean) => Promise<boolean>;
  /** Reads the whole history and selects its last (oldest) commit. */
  revealEnd: (path: string) => Promise<void>;
  /** Selects a commit, loading history as needed. Returns whether it is in the graph. */
  revealCommit: (path: string, oid: string) => Promise<boolean>;
  close: (path: string) => void;
}

/** Pages being fetched, per session, so a page is never requested twice. */
const pending = new Map<number, Set<number>>();

/**
 * Repositories whose graph is being reloaded while the old rows stay on screen.
 * The backend has already closed the old session, so nothing more is fetched
 * from it until the new one is swapped in.
 */
const reloading = new Set<string>();

/** Rows last asked for by the view of each repository: the visible range. */
const visibleRange = new Map<string, { start: number; end: number }>();

/** Pages holding rows `start..end`. */
function pagesOf(start: number, end: number): number[] {
  const first = Math.floor(Math.max(0, start) / PAGE_SIZE);
  const last = Math.floor(Math.max(0, end - 1) / PAGE_SIZE);
  return Array.from({ length: last - first + 1 }, (_, k) => first + k);
}

export const useGraph = create<GraphStore>((set, get) => {
  const patch = (
    path: string,
    session: number | null,
    change: (view: GraphView) => Partial<GraphView>,
  ) => {
    set((state) => {
      const view = state.graphs[path];
      // Drop answers that belong to a graph replaced in the meantime.
      if (!view || (session !== null && view.session !== session)) return state;
      return {
        graphs: { ...state.graphs, [path]: { ...view, ...change(view) } },
      };
    });
  };

  const fetchPage = async (path: string, session: number, page: number) => {
    const inFlight = pending.get(session) ?? new Set<number>();
    if (inFlight.has(page)) return;
    inFlight.add(page);
    pending.set(session, inFlight);
    try {
      const result = await ipc.graphRows(
        session,
        page * PAGE_SIZE,
        (page + 1) * PAGE_SIZE,
      );
      patch(path, session, (view) => ({
        pages: withPage(view.pages, page, result.rows),
        loaded: result.loaded,
        done: result.done,
        width: Math.max(view.width, result.width),
      }));
    } catch (error) {
      // A session replaced by a reload fails quietly; its graph is going away.
      if (!reloading.has(path))
        patch(path, session, () => ({
          status: "error",
          error: toAppError(error),
        }));
    } finally {
      inFlight.delete(page);
    }
  };

  /** The row at `index`, fetched if it is not loaded yet. */
  const rowAt = async (
    path: string,
    session: number,
    index: number,
  ): Promise<GraphRow | null> => {
    const view = get().graphs[path];
    const cached = view ? graphRow(view, index) : undefined;
    if (cached) return cached;
    await fetchPage(path, session, Math.floor(index / PAGE_SIZE));
    const after = get().graphs[path];
    const loaded = after ? graphRow(after, index) : undefined;
    if (loaded) return loaded;
    // The page was already being fetched by someone else; ask for the row alone.
    const page = await ipc.graphRows(session, index, index + 1);
    return page.rows[0] ?? null;
  };

  return {
    graphs: {},
    open: async (path, query) => {
      const previous = get().graphs[path];
      // A reload (after a checkout, commit or fetch) keeps showing the old rows
      // until the new graph has the rows in view, then swaps them in at once.
      // Without a usable previous graph, the view shows "Loading".
      const reload = previous?.status === "ready" && previous.session !== null;
      if (reload) reloading.add(path);
      set((state) => ({
        graphs: {
          ...state.graphs,
          [path]: reload
            ? { ...previous, query }
            : { ...emptyView(query), selected: previous?.selected ?? null },
        },
      }));
      try {
        const openedAt = performance.now();
        const opened = await ipc.graphOpen(path, query);
        const stale = () => get().graphs[path]?.query !== query;
        // A newer open may have started while this one ran.
        if (stale()) {
          void ipc.graphClose(opened.session).catch(() => undefined);
          return;
        }
        const range = visibleRange.get(path) ?? { start: 0, end: PAGE_SIZE };
        const wanted = new Set([0, ...pagesOf(range.start, range.end)]);
        const pages = new Map<number, readonly GraphRow[]>();
        let loaded = 0;
        let done = false;
        let width = 1;
        for (const page of [...wanted].sort((a, b) => a - b)) {
          if (done && page * PAGE_SIZE >= loaded) break;
          const result = await ipc.graphRows(
            opened.session,
            page * PAGE_SIZE,
            (page + 1) * PAGE_SIZE,
          );
          pages.set(page, result.rows);
          loaded = result.loaded;
          done = result.done;
          width = Math.max(width, result.width);
        }
        // The rows moved: the highlighted branch is read again before the swap.
        const highlighted = get().graphs[path]?.highlight?.of;
        const trace = highlighted
          ? await ipc
              .graphTraceBranch(
                opened.session,
                highlighted.oid,
                highlighted.branch,
              )
              .catch(() => null)
          : null;
        if (stale()) {
          void ipc.graphClose(opened.session).catch(() => undefined);
          return;
        }
        // A slow first page of a long history: Git's commit-graph cache may be missing.
        if (loaded >= PAGE_SIZE)
          void ensureCommitGraph(path, performance.now() - openedAt);
        const replaced = get().graphs[path]?.session;
        reloading.delete(path);
        set((state) => {
          const view = state.graphs[path];
          if (!view) return state;
          return {
            graphs: {
              ...state.graphs,
              [path]: {
                ...view,
                session: opened.session,
                info: opened.info,
                status: "ready",
                error: null,
                pages,
                loaded,
                done,
                width,
                highlight:
                  highlighted && trace && view.highlight?.of === highlighted
                    ? { of: highlighted, trace }
                    : null,
              },
            },
          };
        });
        if (replaced && replaced !== opened.session) {
          pending.delete(replaced);
          void ipc.graphClose(replaced).catch(() => undefined);
        }
        // Selected commits keep their selection; their row index may have changed.
        const view = get().graphs[path];
        const selected = view?.selected;
        if (view && selected?.key.startsWith(WORKTREE_KEY)) {
          // Other worktrees' rows come and go with their changes.
          patch(path, opened.session, () => ({ selected: null }));
        } else if (view && selected && selected.key !== WORKING_TREE) {
          const index = await get().locate(path, selected.key);
          patch(path, opened.session, () => ({
            selected: index === null ? null : { key: selected.key, index },
          }));
        } else if (
          view &&
          selected?.key === WORKING_TREE &&
          graphRow(view, 0)?.kind !== "workingTree"
        ) {
          patch(path, opened.session, () => ({ selected: null }));
        }
      } catch (error) {
        if (get().graphs[path]?.query !== query) return;
        reloading.delete(path);
        patch(path, null, () => ({
          status: "error",
          error: toAppError(error),
        }));
      }
    },
    ensure: (path, start, end) => {
      visibleRange.set(path, { start, end });
      const view = get().graphs[path];
      if (!view?.session || reloading.has(path)) return;
      const limit = view.done ? view.loaded : Number.MAX_SAFE_INTEGER;
      const first = Math.floor(start / PAGE_SIZE);
      const last = Math.floor((Math.min(end, limit) - 1) / PAGE_SIZE);
      for (let page = first; page <= last; page++) {
        if (!view.pages.has(page)) void fetchPage(path, view.session, page);
      }
    },
    select: (path, key, index) => {
      patch(path, null, () => ({
        selected: { key, index },
        multi: [],
        focus: null,
      }));
    },
    focusBranch: (path, tip) => {
      patch(path, null, () => ({ focus: tip }));
    },
    highlightBranch: async (path, of) => {
      const session = get().graphs[path]?.session;
      if (!of || !session) {
        patch(path, null, () => ({ highlight: null }));
        return;
      }
      try {
        const trace = await ipc.graphTraceBranch(session, of.oid, of.branch);
        patch(path, session, () => ({
          highlight: trace ? { of, trace } : null,
          focus: null,
        }));
      } catch (error) {
        // A graph reloaded in the meantime: the command can be given again.
        if (get().graphs[path]?.session === session)
          reportError(toAppError(error));
      }
    },
    toggleSelect: (path, key, index) => {
      patch(path, null, (view) => {
        const current =
          view.multi.length > 0
            ? view.multi
            : view.selected
              ? [view.selected.key]
              : [];
        const next = current.includes(key)
          ? current.filter((k) => k !== key)
          : [...current, key];
        // Kept in graph order, newest first.
        const order = (k: string) =>
          k === key
            ? index
            : k === view.selected?.key
              ? (view.selected.index ?? 0)
              : findIndex(view, k);
        next.sort((a, b) => order(a) - order(b));
        const removed = !next.includes(key);
        // A row taken out of the choice is no longer the selected one: the
        // selection moves to the remaining row nearest to it.
        const kept = removed
          ? next.reduce<string | undefined>(
              (best, k) =>
                best === undefined ||
                Math.abs(order(k) - index) < Math.abs(order(best) - index)
                  ? k
                  : best,
              undefined,
            )
          : key;
        return {
          selected:
            kept === undefined
              ? null
              : { key: kept, index: kept === key ? index : order(kept) },
          multi: next.length > 1 ? next : [],
          focus: null,
        };
      });
    },
    clearMulti: (path) => {
      patch(path, null, () => ({ multi: [] }));
    },
    selectRange: (path, key, index) => {
      patch(path, null, (view) => {
        const anchor = view.selected?.index;
        if (anchor === null || anchor === undefined)
          return { selected: { key, index }, multi: [], focus: null };
        const keys = rowsBetween(view, anchor, index);
        return {
          // The anchor stays, so further Shift+clicks extend from it.
          selected: view.selected,
          multi: keys.length > 1 ? keys : [],
          focus: null,
        };
      });
    },
    locate: async (path, oid) => {
      const session = get().graphs[path]?.session;
      if (!session) return null;
      try {
        const index = await ipc.graphLocate(session, oid);
        if (index !== null) get().ensure(path, index, index + 1);
        return index;
      } catch {
        return null;
      }
    },
    revealMatch: async (path, forward) => {
      const view = get().graphs[path];
      if (!view?.session) return false;
      try {
        const index = await ipc.graphFind(
          view.session,
          view.selected?.index ?? null,
          forward,
        );
        if (index === null) return false;
        const row = await rowAt(path, view.session, index);
        if (!row) return false;
        get().select(path, rowKey(row), index);
        return true;
      } catch {
        return false;
      }
    },
    revealEnd: async (path) => {
      const session = get().graphs[path]?.session;
      if (!session) return;
      try {
        // Asking for rows past the end makes the backend read everything.
        const end = await ipc.graphRows(session, 2 ** 31, 2 ** 31 + 1);
        patch(path, session, () => ({ loaded: end.loaded, done: end.done }));
        const last = end.loaded - 1;
        const row = last >= 0 ? await rowAt(path, session, last) : null;
        if (row) get().select(path, rowKey(row), last);
      } catch (error) {
        patch(path, session, () => ({
          status: "error",
          error: toAppError(error),
        }));
      }
    },
    revealCommit: async (path, oid) => {
      const index = await get().locate(path, oid);
      if (index === null) return false;
      get().select(path, oid, index);
      return true;
    },
    close: (path) => {
      visibleRange.delete(path);
      reloading.delete(path);
      const session = get().graphs[path]?.session;
      if (session) {
        pending.delete(session);
        void ipc.graphClose(session).catch(() => undefined);
      }
      set((state) => ({
        graphs: Object.fromEntries(
          Object.entries(state.graphs).filter(([key]) => key !== path),
        ),
      }));
    },
  };
});
