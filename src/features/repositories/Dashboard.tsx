import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Search,
  Star,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  openRepository,
  pickAndOpenRepository,
} from "../../app/repositoryActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { ContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import type { RepoGroup } from "../../types/generated/RepoGroup";
import { EmptyState } from "../../components/ui/EmptyState";
import { IconButton } from "../../components/ui/IconButton";
import { toAppError } from "../../services/ipc";
import { gitReady, useGit } from "../../stores/git";
import { reportError } from "../../stores/notifications";
import { type Summary, useRepositories } from "../../stores/repositories";
import { moveToProfile } from "../../app/profileActions";
import { profileName, useProfiles } from "../../stores/profiles";
import { useUi } from "../../stores/ui";
import type { RepositoryRecord } from "../../types/generated/RepositoryRecord";
import { headLabel, operationLabel } from "../../utils/git";
import { formatDateTime, formatRelative } from "../../utils/time";
import { useNowSeconds } from "../../utils/useNow";
import { GitBanner } from "./GitBanner";
import i18n from "../../i18n";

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

/** Group dialogs: a name for a new or renamed group, or a delete confirmation. */
type GroupDialog =
  | { kind: "name"; group: RepoGroup | null; moveRepository: number | null }
  | { kind: "delete"; group: RepoGroup };

const report = (key: string) => (error: unknown) => {
  reportError(toAppError(error), i18n.t(key));
};

function GroupName({
  dialog,
  onClose,
}: {
  dialog: Extract<GroupDialog, { kind: "name" }>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(dialog.group?.name ?? "");
  const { createGroup, renameGroup, setGroup } = useRepositories.getState();
  const submit = () => {
    if (!name.trim()) return;
    const done = dialog.group
      ? renameGroup(dialog.group.id, name)
      : createGroup(name).then((group) =>
          dialog.moveRepository !== null
            ? setGroup(dialog.moveRepository, group.id)
            : undefined,
        );
    void done.then(onClose, report("dashboard.groups.failed"));
  };
  return (
    <Dialog
      open
      title={t(dialog.group ? "dashboard.groups.rename" : "dashboard.groups.new")}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={!name.trim()}>
            {t("dashboard.groups.save")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("dashboard.groups.name")}
        value={name}
        onChange={setName}
        autoFocus
      />
    </Dialog>
  );
}

function RepositoryRow({
  record,
  onGroupDialog,
}: {
  record: RepositoryRecord;
  onGroupDialog: (dialog: GroupDialog) => void;
}) {
  const { t } = useTranslation();
  const summary = useRepositories((state) => state.summaries[record.path]);
  const forget = useRepositories((state) => state.forget);
  const groups = useRepositories((state) => state.groups);
  const profiles = useProfiles((state) => state.profiles);
  const profile = useProfiles((state) => state.active);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const { setFavorite, setGroup } = useRepositories.getState();
  const menuItems: MenuItem[] = [
    {
      label: t(
        record.favorite
          ? "dashboard.favorites.remove"
          : "dashboard.favorites.add",
      ),
      onSelect: () =>
        void setFavorite(record.id, !record.favorite).catch(
          report("dashboard.groups.failed"),
        ),
    },
    {
      label: t("dashboard.groups.moveTo"),
      children: [
        ...groups.map((group) => ({
          label: group.name,
          onSelect:
            group.id === record.groupId
              ? undefined
              : () =>
                  void setGroup(record.id, group.id).catch(
                    report("dashboard.groups.failed"),
                  ),
        })),
        {
          label: t("dashboard.groups.none"),
          separatorBefore: groups.length > 0,
          onSelect:
            record.groupId === null
              ? undefined
              : () =>
                  void setGroup(record.id, null).catch(
                    report("dashboard.groups.failed"),
                  ),
        },
        {
          label: t("dashboard.groups.newEllipsis"),
          onSelect: () => {
            onGroupDialog({
              kind: "name",
              group: null,
              moveRepository: record.id,
            });
          },
        },
      ],
    },
    ...(profiles.length > 1
      ? [
          {
            label: t("profiles.moveTo"),
            children: profiles
              .filter((p) => p.id !== profile)
              .map((p) => ({
                label: profileName(p),
                onSelect: () => void moveToProfile(record, p.id),
              })),
          },
        ]
      : []),
    {
      label: t("dashboard.removeShort"),
      danger: true,
      separatorBefore: true,
      onSelect: () => {
        remove();
      },
    },
  ];
  const ready = useGit(gitReady);
  const head =
    summary?.status === "ready" ? headLabel(summary.snapshot.head, t) : null;

  const remove = () => {
    forget(record.id).catch((error: unknown) => {
      reportError(toAppError(error), t("dashboard.removeFailed"));
    });
  };

  return (
    <li
      className="group flex items-center gap-1 rounded hover:bg-raised"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <IconButton
        label={t(
          record.favorite
            ? "dashboard.favorites.remove"
            : "dashboard.favorites.add",
        )}
        className={`ml-1 ${record.favorite ? "text-warning" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100"}`}
        onClick={() =>
          void setFavorite(record.id, !record.favorite).catch(
            report("dashboard.groups.failed"),
          )
        }
      >
        <Star size={14} fill={record.favorite ? "currentColor" : "none"} />
      </IconButton>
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
        label={t("dashboard.more")}
        className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setMenu({ x: box.left, y: box.bottom });
        }}
      >
        <MoreHorizontal size={14} />
      </IconButton>
      <IconButton
        label={t("dashboard.remove", { name: record.name })}
        className="mr-1 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        onClick={remove}
      >
        <X size={14} />
      </IconButton>
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          onClose={() => {
            setMenu(null);
          }}
        />
      ) : null}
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

  const groups = useRepositories((state) => state.groups);
  const [dialog, setDialog] = useState<GroupDialog | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return records;
    return records.filter((record) =>
      `${record.name}\n${record.path}`.toLocaleLowerCase().includes(needle),
    );
  }, [records, query]);

  // Favourites first, then each group, then the rest; a search lists matches only.
  const sections = useMemo(() => {
    if (query.trim())
      return [{ key: "all", title: null, group: null, records: visible }];
    const list: {
      key: string;
      title: string | null;
      group: RepoGroup | null;
      records: RepositoryRecord[];
    }[] = [];
    const favorites = visible.filter((r) => r.favorite);
    if (favorites.length > 0)
      list.push({
        key: "favorites",
        title: t("dashboard.favorites.title"),
        group: null,
        records: favorites,
      });
    for (const group of groups) {
      list.push({
        key: `group-${String(group.id)}`,
        title: group.name,
        group,
        records: visible.filter((r) => !r.favorite && r.groupId === group.id),
      });
    }
    const rest = visible.filter(
      (r) => !r.favorite && !groups.some((g) => g.id === r.groupId),
    );
    if (rest.length > 0 || list.length === 0)
      list.push({
        key: "rest",
        title: list.length > 0 ? t("dashboard.groups.other") : null,
        group: null,
        records: rest,
      });
    return list;
  }, [visible, groups, query, t]);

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
        <div className="flex items-center gap-2">
        <label className="flex h-8 flex-1 items-center gap-2 rounded border border-subtle bg-surface px-2 focus-within:border-accent">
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
          <Button
            className="h-8 border border-subtle"
            onClick={() => {
              setDialog({ kind: "name", group: null, moveRepository: null });
            }}
          >
            <FolderPlus size={14} />
            {t("dashboard.groups.newEllipsis")}
          </Button>
        </div>
        {visible.length > 0 ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            {sections.map((section) => (
              <section key={section.key} className="mb-2">
                {section.title !== null ? (
                  <div className="group flex h-7 items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted">
                    <button
                      type="button"
                      aria-expanded={!collapsed.has(section.key)}
                      className="flex min-w-0 flex-1 items-center gap-1 text-left hover:text-fg"
                      onClick={() => {
                        toggle(section.key);
                      }}
                    >
                      {collapsed.has(section.key) ? (
                        <ChevronRight size={14} />
                      ) : (
                        <ChevronDown size={14} />
                      )}
                      <span className="truncate">{section.title}</span>
                      <span className="ml-1 text-fg">
                        {section.records.length}
                      </span>
                    </button>
                    {section.group ? (
                      <span className="flex opacity-0 focus-within:opacity-100 group-hover:opacity-100">
                        <Button
                          className="h-6"
                          onClick={() => {
                            setDialog({
                              kind: "name",
                              group: section.group ?? null,
                              moveRepository: null,
                            });
                          }}
                        >
                          {t("dashboard.groups.renameShort")}
                        </Button>
                        <Button
                          className="h-6"
                          onClick={() => {
                            if (section.group)
                              setDialog({ kind: "delete", group: section.group });
                          }}
                        >
                          {t("dashboard.groups.deleteShort")}
                        </Button>
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {collapsed.has(section.key) ? null : (
                  <ul>
                    {section.records.map((record) => (
                      <RepositoryRow
                        key={record.id}
                        record={record}
                        onGroupDialog={setDialog}
                      />
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        ) : (
          <p className="py-8 text-center text-muted">
            {t("dashboard.noMatches")}
          </p>
        )}
      </div>
      {dialog?.kind === "name" ? (
        <GroupName
          dialog={dialog}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : dialog?.kind === "delete" ? (
        <ConfirmDialog
          title={t("dashboard.groups.deleteTitle", { name: dialog.group.name })}
          confirmLabel={t("dashboard.groups.deleteShort")}
          danger
          onCancel={() => {
            setDialog(null);
          }}
          onConfirm={() => {
            void useRepositories
              .getState()
              .deleteGroup(dialog.group.id)
              .then(() => {
                setDialog(null);
              }, report("dashboard.groups.failed"));
          }}
        >
          <p>{t("dashboard.groups.deleteText")}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
