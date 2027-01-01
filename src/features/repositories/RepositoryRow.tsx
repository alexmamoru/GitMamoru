/** One repository on the dashboard (DASH-2..4, 7, 8). */
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  GitBranch,
  GitCommitHorizontal,
  List,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Square,
  SquareArrowOutUpRight,
  SquareCheck,
  Star,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { openMany } from "../../app/bulkActions";
import { openRepository } from "../../app/repositoryActions";
import { syncRunning } from "../../app/syncActions";
import { IconButton } from "../../components/ui/IconButton";
import { gitReady, useGit } from "../../stores/git";
import { type Summary, useRepositories } from "../../stores/repositories";
import { useTasks } from "../../stores/tasks";
import type { RepositoryRecord } from "../../types/generated/RepositoryRecord";
import { headLabel, operationLabel } from "../../utils/git";
import { formatDateTime, formatRelative } from "../../utils/time";
import { useNowSeconds } from "../../utils/useNow";
import { errorReason } from "../../i18n/errorText";

function Chip({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <span
      title={title}
      className="inline-flex h-5 min-w-0 items-center gap-1 rounded bg-raised px-1.5 group-hover:bg-canvas"
    >
      {children}
    </span>
  );
}

function Status({ summary }: { summary: Summary | undefined }) {
  const { t } = useTranslation();
  // No summary is requested while Git is unavailable.
  if (!summary) return null;
  if (summary.status === "loading")
    return <span className="text-muted">{t("common.loading")}</span>;
  if (summary.status === "error")
    return (
      <span
        className="flex min-w-0 items-center gap-1 text-danger"
        title={summary.error.detail ?? undefined}
      >
        <AlertTriangle size={12} className="shrink-0" />
        <span className="truncate">{errorReason(summary.error)}</span>
      </span>
    );
  const { head, upstream, changes, operation, isBare } = summary.data;
  const HeadIcon = head.kind === "detached" ? GitCommitHorizontal : GitBranch;
  return (
    <>
      <Chip title={headLabel(head, t)}>
        <HeadIcon size={12} className="shrink-0 text-muted" />
        <span className="truncate">
          {head.kind === "detached" ? "HEAD" : head.name}
        </span>
      </Chip>
      {upstream && (upstream.ahead || upstream.behind) ? (
        <Chip title={upstream.name}>
          {upstream.ahead ? (
            <span className="flex items-center text-success">
              <ArrowUp size={12} />
              {upstream.ahead}
            </span>
          ) : null}
          {upstream.behind ? (
            <span className="flex items-center text-caution">
              <ArrowDown size={12} />
              {upstream.behind}
            </span>
          ) : null}
        </Chip>
      ) : null}
      {changes && changes.total > 0 ? (
        <Chip title={t("dashboard.changes", { count: changes.total })}>
          {changes.conflicted > 0 ? (
            <span className="flex items-center gap-0.5 text-danger">
              <AlertTriangle size={11} />
              {changes.conflicted}
            </span>
          ) : null}
          {changes.modified > 0 ? (
            <span className="flex items-center gap-0.5">
              <Pencil size={11} className="text-caution" />
              {changes.modified}
            </span>
          ) : null}
          {changes.added > 0 ? (
            <span className="flex items-center gap-0.5">
              <Plus size={12} className="text-success" />
              {changes.added}
            </span>
          ) : null}
          {changes.deleted > 0 ? (
            <span className="flex items-center gap-0.5">
              <Minus size={12} className="text-danger" />
              {changes.deleted}
            </span>
          ) : null}
        </Chip>
      ) : null}
      {operation ? (
        <span className="truncate text-danger">
          {operationLabel(operation, t)}
        </span>
      ) : null}
      {isBare ? (
        <span className="text-muted">{t("repository.bare")}</span>
      ) : null}
    </>
  );
}

export function RepositoryRow({
  record,
  selected,
  onSelect,
  onMenu,
  open,
  remove,
}: {
  record: RepositoryRecord;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onMenu: (place: { x: number; y: number }) => void;
  /** It has a tab in this profile. */
  open: boolean;
  /** What the cross does in this section. */
  remove: { label: string; run: () => void };
}) {
  const { t, i18n } = useTranslation();
  const summary = useRepositories((state) => state.summaries[record.path]);
  const { setFavorite } = useRepositories.getState();
  const busy = useTasks((state) => syncRunning(state.running, record.path));
  const ready = useGit(gitReady);
  const now = useNowSeconds();
  const data = summary?.status === "ready" ? summary.data : null;
  const commit = data?.lastCommit;
  return (
    <li
      className={`group flex h-[34px] items-center gap-2 rounded pl-9 pr-2 hover:bg-raised ${selected ? "bg-selection/50" : ""}`}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <label
        className={`flex size-6 shrink-0 items-center justify-center rounded has-focus-visible:outline has-focus-visible:outline-accent ${selected ? "text-accent" : "text-muted hover:text-fg"}`}
      >
        <input
          type="checkbox"
          className="sr-only"
          aria-label={t("dashboard.select", { name: record.name })}
          checked={selected}
          onChange={(event) => {
            onSelect(event.target.checked);
          }}
        />
        {selected ? <SquareCheck size={15} /> : <Square size={15} />}
      </label>
      <button
        type="button"
        disabled={!ready}
        title={record.path}
        className="grid h-full min-w-0 flex-1 grid-cols-[minmax(8rem,16rem)_minmax(4rem,14rem)_minmax(12rem,1fr)] items-center gap-4 pl-2 text-left disabled:cursor-not-allowed xl:grid-cols-[minmax(8rem,16rem)_minmax(4rem,14rem)_minmax(12rem,1fr)_minmax(0,1fr)]"
        onClick={() => void openRepository(record.path)}
      >
        <span className="truncate text-fg">{record.name}</span>
        <span className="truncate text-muted">{data?.owner}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs">
          <Status summary={summary} />
          {busy ? (
            <Loader2 size={13} className="shrink-0 animate-spin text-accent" />
          ) : null}
        </span>
        <span
          className="hidden truncate text-xs text-muted xl:block"
          title={
            commit
              ? `${commit.subject}\n${commit.author}, ${formatDateTime(commit.time, i18n.language)}`
              : undefined
          }
        >
          {commit
            ? `${formatRelative(commit.time, now, i18n.language)} · ${commit.subject}`
            : null}
        </span>
      </button>
      <IconButton
        label={t(
          record.favorite
            ? "dashboard.favorites.remove"
            : "dashboard.favorites.add",
        )}
        className={
          record.favorite
            ? "text-warning"
            : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        }
        onClick={() => void setFavorite(record.id, !record.favorite)}
      >
        <Star size={14} fill={record.favorite ? "currentColor" : "none"} />
      </IconButton>
      <IconButton
        label={t("dashboard.openInTab")}
        disabled={!ready || open}
        onClick={() => {
          openMany([record]);
        }}
      >
        <SquareArrowOutUpRight size={14} />
      </IconButton>
      <IconButton
        label={t("dashboard.more")}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          onMenu({ x: box.left, y: box.bottom });
        }}
      >
        <List size={15} />
      </IconButton>
      <IconButton label={remove.label} onClick={remove.run}>
        <X size={14} />
      </IconButton>
    </li>
  );
}
