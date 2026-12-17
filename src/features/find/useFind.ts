/** Searching the displayed lines of a view that draws only those in sight. */
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { registerFinder } from "./finders";
import { type FindLine, findMatches, markHtml, matchFrom } from "./matches";

export interface Find {
  shown: boolean;
  query: string;
  matchCase: boolean;
  count: number;
  /** Position of the current match, from 0; -1 without matches. */
  index: number;
  open: () => void;
  close: () => void;
  search: (query: string) => void;
  setMatchCase: (value: boolean) => void;
  step: (direction: 1 | -1) => void;
}

/** Marks the matches of one line in its HTML. */
export type Marker = (row: number, column: string, html: string) => string;

/** Text selected in the page, when it is short and of one line. */
function selectedText(): string {
  const text = window.getSelection()?.toString() ?? "";
  return text.length <= 200 && !text.includes("\n") ? text : "";
}

export function useFind({
  lines,
  topRow,
  reveal,
  revealSideways,
  container,
}: {
  lines: () => FindLine[];
  /** The first row in sight, where a new search starts. */
  topRow: () => number;
  /** Scrolls to a row when it is not in sight. */
  reveal: (row: number) => void;
  /** Scrolls sideways to the current match, once it is drawn. */
  revealSideways: (mark: HTMLElement) => void;
  /** Where the lines are drawn; focused when the search closes. */
  container: RefObject<HTMLElement | null>;
}): {
  find: Find;
  mark: Marker | null;
  /** The search field, for `FindBar`. */
  input: RefObject<HTMLInputElement | null>;
} {
  const [shown, setShown] = useState(false);
  const [query, setQuery] = useState("");
  const [matchCase, setCase] = useState(false);
  const [chosen, setChosen] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const from = useRef(0);
  /** The current match is to be scrolled to once it is drawn. */
  const pending = useRef(false);

  const matches = useMemo(
    () => (shown ? findMatches(lines(), query, matchCase) : []),
    [shown, lines, query, matchCase],
  );
  const index = matches.length === 0 ? -1 : Math.min(chosen, matches.length - 1);
  const current = matches[index];

  // Read by callbacks that must not change with every scroll.
  const view = useRef({ topRow, reveal, revealSideways });
  useLayoutEffect(() => {
    view.current = { topRow, reveal, revealSideways };
  });

  const restart = useCallback(
    (text: string, sameCase: boolean) => {
      const found = findMatches(lines(), text, sameCase);
      const start = matchFrom(found, from.current);
      setChosen(start);
      const match = found[start];
      pending.current = match !== undefined;
      if (match) view.current.reveal(match.row);
    },
    [lines],
  );
  const search = useCallback(
    (text: string) => {
      setQuery(text);
      restart(text, matchCase);
    },
    [matchCase, restart],
  );
  const setMatchCase = useCallback(
    (value: boolean) => {
      setCase(value);
      restart(query, value);
    },
    [query, restart],
  );
  // Found only now, e.g. after the whole file was shown: go there.
  const none = useRef(false);
  useEffect(() => {
    const found = matches[0];
    if (none.current && found) {
      pending.current = true;
      view.current.reveal(found.row);
    }
    none.current = shown && query !== "" && matches.length === 0;
  }, [matches, shown, query]);
  const open = useCallback(() => {
    if (!shown) {
      from.current = view.current.topRow();
      setShown(true);
    }
    const selected =
      document.activeElement === input.current ? "" : selectedText();
    if (selected) search(selected);
    else if (!shown && query) restart(query, matchCase);
    // The field is there after the next render.
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }, [shown, query, matchCase, search, restart]);
  const step = useCallback(
    (direction: 1 | -1) => {
      if (!shown) {
        open();
        return;
      }
      if (matches.length === 0) return;
      const next = (index + direction + matches.length) % matches.length;
      setChosen(next);
      const match = matches[next];
      pending.current = true;
      if (match) {
        // Typing on continues from here.
        from.current = match.row;
        view.current.reveal(match.row);
      }
    },
    [shown, open, matches, index],
  );
  const close = useCallback(() => {
    setShown(false);
    container.current?.focus();
  }, [container]);

  useEffect(
    () =>
      registerFinder({
        open,
        step,
        close: () => {
          if (shown) close();
          return shown;
        },
      }),
    [open, step, close, shown],
  );

  // After each render: the rows of the match may come only with the scroll.
  useLayoutEffect(() => {
    if (!pending.current) return;
    const element = container.current?.querySelector<HTMLElement>(
      "mark[data-current]",
    );
    if (!element) return;
    pending.current = false;
    view.current.revealSideways(element);
  });

  const mark = useMemo<Marker | null>(() => {
    if (matches.length === 0) return null;
    const byLine = new Map<
      string,
      { start: number; end: number; current: boolean }[]
    >();
    for (const match of matches) {
      const key = `${String(match.row)}:${match.column}`;
      const range = {
        start: match.start,
        end: match.end,
        current: match === current,
      };
      const list = byLine.get(key);
      if (list) list.push(range);
      else byLine.set(key, [range]);
    }
    return (row, column, html) =>
      markHtml(html, byLine.get(`${String(row)}:${column}`) ?? []);
  }, [matches, current]);

  return {
    find: {
      shown,
      query,
      matchCase,
      count: matches.length,
      index,
      open,
      close,
      search,
      setMatchCase,
      step,
    },
    mark,
    input,
  };
}
