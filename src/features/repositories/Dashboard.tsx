import {
  AlertTriangle,
  Download,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Search,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  openRepository,
  pickAndOpenRepository,
} from "../../app/repositoryActions";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { IconButton } from "../../components/ui/IconButton";
import { toAppError } from "../../services/ipc";
import { gitReady, useGit } from "../../stores/git";
import { reportError } from "../../stores/notifications";
import { type Summary, useRepositories } from "../../stores/repositories";
import { useUi } from "../../stores/ui";
import type { RepositoryRecord } from "../../types/generated/RepositoryRecord";
import { headLabel, operationLabel } from "../../utils/git";
import { formatDateTime, formatRelative } from "../../utils/time";
import { useNowSeconds } from "../../utils/useNow";
import { GitBanner } from "./GitBanner";

function RepositoryActions() {
  const { t } = useTranslation();
  const ready = useGit(gitReady);
  const openDialog = useUi((state) => state.openDialog);
  const reason = ready ? undefined : t("git.unavailable");
  return (
    <>
      <Button
        className="border border-subtle"
        disabled={!ready}
        title={reason}
        onClick={() => void pickAndOpenRepository()}
      >
        <FolderOpen size={14} />
        {t("dashboard.open")}
      </Button>
      <Button
        className="border border-subtle"
        disabled={!ready}
        title={reason}
        onClick={() => {
          openDialog("clone");
        }}
      >
        <Download size={14} />
        {t("dashboard.clone")}
      </Button>
      <Button
        className="border border-subtle"
        disabled={!ready}
        title={reason}
        onClick={() => {
          openDialog("init");
        }}
      >
        <FolderPlus size={14} />
        {t("dashboard.init")}
      </Button>
    </>
  );
}

function SummaryLine({ summary }: { summary: Summary | undefined }) {
  const { t, i18n } = useTranslation();
  const now = useNowSeconds();
  // No summary is requested while Git is unavailable.
  if (!summary) return null;
  if (summary.status === "loading")
    return <span className="text-muted">{t("common.loading")}</span>;
  if (summary.status === "error") {
    return (
      <span
        className="flex items-center gap-1 text-danger"
        title={summary.error.detail ?? undefined}
      >
        <AlertTriangle size={12} />
        {t(`errors.${summary.error.code}`)}
      </span>
    );
  }
  const { snapshot } = summary;
  const changes = snapshot.changes;
  const commit = snapshot.lastCommit;
  return (
    <span className="flex min-w-0 items-center gap-2 text-muted">
      {snapshot.info.operation ? (
        <span className="shrink-0 text-danger">
          {operationLabel(snapshot.info.operation, t)}
        </span>
      ) : null}
      {changes ? (
        <span className={`shrink-0 ${changes.total > 0 ? "text-fg" : ""}`}>
          {changes.total > 0
            ? t("dashboard.changes", { count: changes.total })
            : t("dashboard.clean")}
        </span>
      ) : (
        <span className="shrink-0">{t("repository.bare")}</span>
      )}
      {commit ? (
        <span
          className="truncate"
          title={formatDateTime(commit.time, i18n.language)}
        >
          · {commit.subject} · {formatRelative(commit.time, now, i18n.language)}
        </span>
      ) : null}
    </span>
  );
}

function RepositoryRow({ record }: { record: RepositoryRecord }) {
  const { t } = useTranslation();
  const summary = useRepositories((state) => state.summaries[record.path]);
  const forget = useRepositories((state) => state.forget);
  const ready = useGit(gitReady);
  const head =
    summary?.status === "ready" ? headLabel(summary.snapshot.head, t) : null;

  const remove = () => {
    forget(record.id).catch((error: unknown) => {
      reportError(toAppError(error), t("dashboard.removeFailed"));
    });
  };

  return (
    <li className="group flex items-center gap-1 rounded hover:bg-raised">
      <button
        type="button"
        disabled={!ready}
        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left disabled:cursor-not-allowed"
        onClick={() => void openRepository(record.path)}
      >
        <FolderGit2 size={18} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate font-medium text-fg">{record.name}</span>
            <span className="truncate font-mono text-xs text-muted">
              {record.path}
            </span>
          </span>
          <span className="mt-0.5 flex text-xs">
            <SummaryLine summary={summary} />
          </span>
        </span>
        {head ? (
          <span className="max-w-48 shrink-0 truncate text-xs text-fg">
            {head}
          </span>
        ) : null}
      </button>
      <IconButton
        label={t("dashboard.remove", { name: record.name })}
        className="mr-1 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        onClick={remove}
      >
        <X size={14} />
      </IconButton>
    </li>
  );
}

export function Dashboard() {
  const { t } = useTranslation();
  const records = useRepositories((state) => state.records);
  const refreshSummaries = useRepositories((state) => state.refreshSummaries);
  const ready = useGit(gitReady);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (ready) void refreshSummaries();
  }, [ready, refreshSummaries]);

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return records;
    return records.filter((record) =>
      `${record.name}\n${record.path}`.toLocaleLowerCase().includes(needle),
    );
  }, [records, query]);

  if (records.length === 0) {
    return (
      <div className="flex h-full flex-col">
        <GitBanner />
        <EmptyState
          icon={<FolderGit2 size={40} strokeWidth={1.25} />}
          title={t("dashboard.empty.title")}
          description={t("dashboard.empty.description")}
        >
          <RepositoryActions />
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <GitBanner />
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-4 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-lg font-semibold">
            {t("dashboard.title")}
          </h1>
          <RepositoryActions />
        </div>
        <label className="flex h-8 items-center gap-2 rounded border border-subtle bg-surface px-2 focus-within:border-accent">
          <Search size={14} className="text-muted" />
          <input
            type="search"
            className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
            placeholder={t("dashboard.search")}
            aria-label={t("dashboard.search")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
        </label>
        {visible.length > 0 ? (
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {visible.map((record) => (
              <RepositoryRow key={record.id} record={record} />
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-muted">
            {t("dashboard.noMatches")}
          </p>
        )}
      </div>
    </div>
  );
}
