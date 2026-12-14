import { create } from "zustand";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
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
    const farthest = [...next.keys()].sort((a, b) => Math.abs(b - page) - Math.abs(a - page));
    for (const key of farthest.slice(0, next.size - MAX_PAGES)) next.delete(key);
  }
  return next;
}

export const EMPTY_FILTER: CommitFilter = { author: null, text: null, since: null, until: null };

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
  };
}

interface GraphStore {
  graphs: Record<string, GraphView | undefined>;
  /** (Re)loads the graph of a repository with `query`; keeps the selection. */
  open: (path: string, query: GraphQuery) => Promise<void>;
  /** Makes sure rows `start..end` are loaded or being loaded. */
  ensure: (path: string, start: number, end: number) => void;
  select: (path: string, key: string, index: number | null) => void;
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

export const useGraph = create<GraphStore>((set, get) => {
  const patch = (path: string, session: number | null, change: (view: GraphView) => Partial<GraphView>) => {
    set((state) => {
      const view = state.graphs[path];
      // Drop answers that belong to a graph replaced in the meantime.
      if (!view || (session !== null && view.session !== session)) return state;
      return { graphs: { ...state.graphs, [path]: { ...view, ...change(view) } } };
    });
  };

  const fetchPage = async (path: string, session: number, page: number) => {
    const inFlight = pending.get(session) ?? new Set<number>();
    if (inFlight.has(page)) return;
    inFlight.add(page);
    pending.set(session, inFlight);
    try {
      const result = await ipc.graphRows(session, page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
      patch(path, session, (view) => ({
        pages: withPage(view.pages, page, result.rows),
        loaded: result.loaded,
        done: result.done,
        width: Math.max(view.width, result.width),
      }));
    } catch (error) {
      patch(path, session, () => ({ status: "error", error: toAppError(error) }));
    } finally {
      inFlight.delete(page);
    }
  };

  /** The row at `index`, fetched if it is not loaded yet. */
  const rowAt = async (path: string, session: number, index: number): Promise<GraphRow | null> => {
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
      set((state) => ({
        graphs: { ...state.graphs, [path]: { ...emptyView(query), selected: previous?.selected ?? null } },
      }));
      try {
        const opened = await ipc.graphOpen(path, query);
        // A newer open may have started while this one ran.
        if (get().graphs[path]?.query !== query) {
          void ipc.graphClose(opened.session).catch(() => undefined);
          return;
        }
        patch(path, null, () => ({ session: opened.session, info: opened.info, status: "ready" }));
        await fetchPage(path, opened.session, 0);
        // Selected commits keep their selection; their row index may have changed.
        const view = get().graphs[path];
        const selected = view?.selected;
        if (view && selected && selected.key !== WORKING_TREE) {
          const index = await get().locate(path, selected.key);
          patch(path, opened.session, () => ({ selected: index === null ? null : { key: selected.key, index } }));
        } else if (view && selected?.key === WORKING_TREE && graphRow(view, 0)?.kind !== "workingTree") {
          patch(path, opened.session, () => ({ selected: null }));
        }
      } catch (error) {
        patch(path, null, () => ({ status: "error", error: toAppError(error) }));
      }
    },
    ensure: (path, start, end) => {
      const view = get().graphs[path];
      if (!view?.session) return;
      const limit = view.done ? view.loaded : Number.MAX_SAFE_INTEGER;
      const first = Math.floor(start / PAGE_SIZE);
      const last = Math.floor((Math.min(end, limit) - 1) / PAGE_SIZE);
      for (let page = first; page <= last; page++) {
        if (!view.pages.has(page)) void fetchPage(path, view.session, page);
      }
    },
    select: (path, key, index) => {
      patch(path, null, () => ({ selected: { key, index } }));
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
        const index = await ipc.graphFind(view.session, view.selected?.index ?? null, forward);
        if (index === null) return false;
        const row = await rowAt(path, view.session, index);
        if (!row) return false;
        get().select(path, row.kind === "workingTree" ? WORKING_TREE : row.oid, index);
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
        if (row) get().select(path, row.kind === "workingTree" ? WORKING_TREE : row.oid, last);
      } catch (error) {
        patch(path, session, () => ({ status: "error", error: toAppError(error) }));
      }
    },
    revealCommit: async (path, oid) => {
      const index = await get().locate(path, oid);
      if (index === null) return false;
      get().select(path, oid, index);
      return true;
    },
    close: (path) => {
      const session = get().graphs[path]?.session;
      if (session) {
        pending.delete(session);
        void ipc.graphClose(session).catch(() => undefined);
      }
      set((state) => ({ graphs: Object.fromEntries(Object.entries(state.graphs).filter(([key]) => key !== path)) }));
    },
  };
});
