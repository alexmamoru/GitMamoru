import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../../components/ui/IconButton";
import { notifyInfo } from "../../stores/notifications";
import { EMPTY_FILTER, type GraphView, useGraph } from "../../stores/graph";
import { useUi } from "../../stores/ui";
import type { CommitFilter } from "../../types/generated/CommitFilter";
import type { RefInfo } from "../../types/generated/RefInfo";

const DEBOUNCE_MS = 400;

export interface Draft {
  author: string;
  text: string;
  since: string;
  until: string;
  /** A file or folder. */
  path: string;
  /** "", "merge", "noMerge" or a Conventional Commits type. */
  kind: string;
}

/** Commit types offered (GRAPH-14): merges, and Conventional Commits prefixes. */
const KINDS = [
  "merge",
  "noMerge",
  "feat",
  "fix",
  "docs",
  "refactor",
  "perf",
  "test",
  "build",
  "ci",
  "chore",
  "style",
  "revert",
] as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A date field is applied once it is empty or a complete `YYYY-MM-DD`. */
export function dateProblem(value: string): boolean {
  const trimmed = value.trim();
  return trimmed !== "" && !DATE.test(trimmed);
}

export function toFilter(draft: Draft): CommitFilter {
  const value = (s: string) => (s.trim() === "" ? null : s.trim());
  const date = (s: string) => (dateProblem(s) ? null : value(s));
  return {
    author: value(draft.author),
    text: value(draft.text),
    since: date(draft.since),
    until: date(draft.until),
    path: value(draft.path),
    kind: value(draft.kind),
  };
}

function sameFilter(a: CommitFilter, b: CommitFilter) {
  return (
    a.author === b.author &&
    a.text === b.text &&
    a.since === b.since &&
    a.until === b.until &&
    a.path === b.path &&
    a.kind === b.kind
  );
}

const inputClass =
  "h-7 min-w-0 rounded border border-subtle bg-raised px-2 text-xs text-fg outline-none placeholder:text-muted focus:border-accent";

/** Branch selection limits the graph; author, text and dates mark matching commits (GRAPH-12, GRAPH-13). */
export function GraphFilters({
  path,
  view,
}: {
  path: string;
  view: GraphView;
}) {
  const { t } = useTranslation();
  const open = useGraph((state) => state.open);
  const revealMatch = useGraph((state) => state.revealMatch);
  const searchFocus = useUi((state) => state.searchFocus);
  const searchRef = useRef<HTMLInputElement>(null);
  const { query } = view;
  const [draft, setDraft] = useState<Draft>({
    author: query.filter.author ?? "",
    text: query.filter.text ?? "",
    since: query.filter.since ?? "",
    until: query.filter.until ?? "",
    path: query.filter.path ?? "",
    kind: query.filter.kind ?? "",
  });

  // Apply the typed filter after a pause.
  useEffect(() => {
    const filter = toFilter(draft);
    if (sameFilter(filter, query.filter)) return;
    const timer = setTimeout(() => {
      void open(path, {
        ...query,
        filter,
        flat: query.flat && !sameFilter(filter, EMPTY_FILTER),
      });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [draft, open, path, query]);

  useEffect(() => {
    if (searchFocus > 0) searchRef.current?.focus();
  }, [searchFocus]);

  const groups = useMemo(() => {
    const refs = view.info?.refs ?? [];
    const of = (kind: RefInfo["kind"]) => refs.filter((r) => r.kind === kind);
    return [
      ["local", of("local")],
      ["remote", of("remote")],
      ["tag", of("tag")],
    ] as const;
  }, [view.info]);

  const filtering = !sameFilter(query.filter, EMPTY_FILTER);
  const matchCount = view.info?.matchCount;
  const step = (forward: boolean) => {
    void revealMatch(path, forward).then((found) => {
      if (!found) notifyInfo(t("graph.filter.noMoreMatches"));
    });
  };
  const set = (key: keyof Draft) => (event: { target: { value: string } }) => {
    setDraft({ ...draft, [key]: event.target.value });
  };

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
      <select
        aria-label={t("graph.filter.branch")}
        className={`${inputClass} max-w-52`}
        value={query.refs?.[0] ?? ""}
        onChange={(event) => {
          void open(path, {
            ...query,
            refs: event.target.value ? [event.target.value] : null,
          });
        }}
      >
        <option value="">{t("graph.filter.allBranches")}</option>
        {groups.map(([kind, refs]) =>
          refs.length > 0 ? (
            <optgroup key={kind} label={t(`graph.filter.groups.${kind}`)}>
              {refs.map((ref) => (
                <option key={ref.fullName} value={ref.fullName}>
                  {ref.name}
                </option>
              ))}
            </optgroup>
          ) : null,
        )}
      </select>
      <label className="flex min-w-32 flex-1 items-center gap-1.5">
        <Search size={13} className="shrink-0 text-muted" />
        <input
          ref={searchRef}
          type="search"
          aria-label={t("graph.filter.text")}
          placeholder={t("graph.filter.text")}
          className={`${inputClass} flex-1`}
          value={draft.text}
          onChange={set("text")}
          onKeyDown={(event) => {
            if (event.key === "Enter") step(!event.shiftKey);
          }}
        />
      </label>
      <input
        aria-label={t("graph.filter.author")}
        placeholder={t("graph.filter.author")}
        className={`${inputClass} w-28`}
        value={draft.author}
        onChange={set("author")}
      />
      <input
        aria-label={t("graph.filter.path")}
        placeholder={t("graph.filter.path")}
        title={t("graph.filter.pathHint")}
        className={`${inputClass} w-28 font-mono`}
        value={draft.path}
        onChange={set("path")}
      />
      <select
        aria-label={t("graph.filter.kind")}
        title={t("graph.filter.kind")}
        className={`${inputClass} w-24`}
        value={draft.kind}
        onChange={(event) => {
          setDraft((current) => ({ ...current, kind: event.target.value }));
        }}
      >
        <option value="">{t("graph.filter.anyKind")}</option>
        {KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {kind === "merge" || kind === "noMerge"
              ? t(`graph.filter.kinds.${kind}`)
              : `${kind}:`}
          </option>
        ))}
      </select>
      {(["since", "until"] as const).map((key) => (
        <input
          key={key}
          aria-label={t(`graph.filter.${key}`)}
          title={`${t(`graph.filter.${key}`)} (YYYY-MM-DD)`}
          placeholder={t(`graph.filter.${key}`)}
          aria-invalid={dateProblem(draft[key]) || undefined}
          className={`${inputClass} w-[5.5rem] font-mono aria-invalid:border-danger`}
          value={draft[key]}
          onChange={set(key)}
        />
      ))}
      {filtering ? (
        <>
          <label className="flex items-center gap-1 text-xs text-muted">
            <input
              type="checkbox"
              checked={query.flat}
              onChange={(event) => {
                void open(path, { ...query, flat: event.target.checked });
              }}
            />
            {t("graph.filter.onlyMatching")}
          </label>
          {!query.flat && matchCount !== null && matchCount !== undefined ? (
            <span className="text-xs text-muted">
              {t("graph.filter.matches", { count: matchCount })}
            </span>
          ) : null}
          {!query.flat ? (
            <>
              <IconButton
                label={`${t("graph.filter.previous")} (Shift+F3)`}
                className="size-6"
                onClick={() => {
                  step(false);
                }}
              >
                <ChevronUp size={14} />
              </IconButton>
              <IconButton
                label={`${t("graph.filter.next")} (F3)`}
                className="size-6"
                onClick={() => {
                  step(true);
                }}
              >
                <ChevronDown size={14} />
              </IconButton>
            </>
          ) : null}
          <IconButton
            label={t("graph.filter.clear")}
            className="size-6"
            onClick={() => {
              setDraft({
                author: "",
                text: "",
                since: "",
                until: "",
                path: "",
                kind: "",
              });
            }}
          >
            <X size={14} />
          </IconButton>
        </>
      ) : null}
    </div>
  );
}
