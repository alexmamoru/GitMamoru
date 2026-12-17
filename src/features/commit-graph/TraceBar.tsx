import { GitBranch, GitMerge, Highlighter, X } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../../components/ui/IconButton";
import { useGraph } from "../../stores/graph";
import type { BranchTrace } from "../../types/generated/BranchTrace";
import type { TraceLink } from "../../types/generated/TraceLink";
import { type TraceMark, mergeTargets, nextLink } from "./trace";

/** Badges before a commit's message: the branch starts here, was merged here. */
export function TraceBadges({ mark }: { mark: TraceMark }) {
  const { t } = useTranslation();
  const badge = (icon: ReactNode, text: string, tone: string) => (
    <span
      className={`mr-1.5 inline-flex items-center gap-1 rounded border px-1.5 align-middle text-[0.85em] font-medium leading-[1.5] text-fg ${tone}`}
    >
      {icon}
      {text}
    </span>
  );
  return (
    <>
      {mark.base
        ? badge(
            <GitBranch size={11} aria-hidden />,
            mark.base.name
              ? t("graph.trace.from", { name: mark.base.name })
              : t("graph.trace.start"),
            "border-accent bg-accent/20",
          )
        : null}
      {mark.merge
        ? badge(
            <GitMerge size={11} aria-hidden />,
            mark.merge.name
              ? t("graph.trace.into", { name: mark.merge.name })
              : t("graph.trace.merged"),
            "border-success bg-success/20",
          )
        : null}
    </>
  );
}

/** Over the graph: which branch is highlighted, where it comes from and went. */
export function TraceBar({
  path,
  trace,
  selected,
}: {
  path: string;
  trace: BranchTrace;
  selected: number | null;
}) {
  const { t } = useTranslation();
  // Escape takes the highlight off wherever the focus is, unless it has
  // something else to close or leave. In the capture phase an open menu is
  // still there to be seen.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (
        target?.closest("input, textarea, select, [contenteditable=true]") ||
        document.querySelector('[role="menu"], dialog[open]')
      )
        return;
      void useGraph.getState().highlightBranch(path, null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
    };
  }, [path]);
  const go = (link: TraceLink | undefined) => {
    if (link) useGraph.getState().select(path, link.oid, link.index);
  };
  const jump = (key: string, text: string, onClick: () => void) => (
    <button
      key={key}
      type="button"
      title={t("graph.trace.show")}
      className="max-w-60 truncate rounded border border-subtle bg-raised px-1.5 leading-5 text-fg hover:border-accent"
      onClick={onClick}
    >
      {text}
    </button>
  );
  const { base } = trace;
  const targets = mergeTargets(trace);
  return (
    <div
      role="status"
      className="flex shrink-0 items-start gap-2 border-b border-accent bg-accent/10 px-2 py-1 text-xs"
    >
      <Highlighter size={14} className="mt-1 shrink-0 text-accent" aria-hidden />
      <div className="flex max-h-20 min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 overflow-y-auto">
        <span className="truncate font-semibold leading-5">
          {trace.name ?? t("graph.trace.unnamed")}
        </span>
        <span className="text-muted">
          {t("graph.trace.commits", { count: trace.commits.length })}
        </span>
        {base ? (
          <>
            <span className="text-muted">· {t("graph.trace.createdFrom")}</span>
            {jump("base", base.name ?? base.oid.slice(0, 7), () => {
              go(base);
            })}
          </>
        ) : null}
        <span className="text-muted">
          ·{" "}
          {t(
            targets.length > 0 ? "graph.trace.mergedInto" : "graph.trace.notMerged",
          )}
        </span>
        {targets.map(({ name, links }) =>
          jump(
            `merge:${name ?? ""}`,
            `${name ?? "?"}${links.length > 1 ? ` ×${String(links.length)}` : ""}`,
            () => {
              go(nextLink(links, selected));
            },
          ),
        )}
      </div>
      <IconButton
        label={`${t("graph.menu.unhighlightBranch")} (Esc)`}
        className="size-5 shrink-0"
        onClick={() => {
          void useGraph.getState().highlightBranch(path, null);
        }}
      >
        <X size={14} />
      </IconButton>
    </div>
  );
}
