import {
  ArrowDownToLine,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  MoreVertical,
  RefreshCw,
  Search,
  SquareArrowOutUpRight,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  changeMany,
  closeMany,
  fetchMany,
  openMany,
  pullMany,
} from "../../app/bulkActions";
import { moveToProfile } from "../../app/profileActions";
import {
  openRepository,
  pickAndOpenRepository,
  requestCloseTab,
} from "../../app/repositoryActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { ContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { Dialog } from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { IconButton } from "../../components/ui/IconButton";
import { TextField } from "../../components/ui/TextField";
import i18n from "../../i18n";
import { toAppError } from "../../services/ipc";
import { gitReady, useGit } from "../../stores/git";
import { reportError } from "../../stores/notifications";
import { profileName, useProfiles } from "../../stores/profiles";
import { useRepositories } from "../../stores/repositories";
import { useSettings } from "../../stores/settings";
import type { PullMode } from "../../stores/settingsModel";
import { useTabs } from "../../stores/tabs";
import { useUi } from "../../stores/ui";
import type { RepoGroup } from "../../types/generated/RepoGroup";
import type { RepositoryRecord } from "../../types/generated/RepositoryRecord";
import {
  type DashboardSection,
  dashboardSections,
  isCollapsed,
  matches,
} from "./dashboardSections";
import { GitBanner } from "./GitBanner";
import { RepositoryRow } from "./RepositoryRow";

/** Opening more tabs than this at once asks first. */
const MANY_TABS = 10;

const PULL_MODES: PullMode[] = ["merge", "fastForwardOnly", "rebase"];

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

/** Group dialogs: a name for a new or renamed group, or a delete confirmation. */
type GroupDialog =
  | { kind: "name"; group: RepoGroup | null; move: RepositoryRecord[] }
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
          changeMany(dialog.move, (r) => setGroup(r.id, group.id)),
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

type Place = { x: number; y: number };

/** An action on several repositories that is confirmed first. */
interface Question {
  title: string;
  text: string;
  confirm: string;
  danger?: boolean;
  run: () => void;
}

/** What can be done with one or several repositories, as menu entries. */
function useRepositoryMenu(
  onDialog: (dialog: GroupDialog) => void,
  ask: (question: Question) => void,
) {
  const { t } = useTranslation();
  const ready = useGit(gitReady);
  const groups = useRepositories((state) => state.groups);
  const { profiles, active } = useProfiles();
  const { setFavorite, setGroup, forget } = useRepositories.getState();

  return (records: RepositoryRecord[]): MenuItem[] => {
    const [only] = records.length === 1 ? records : [];
    const some = records.length > 0;
    const allFavorite = some && records.every((r) => r.favorite);
    const removeAll = () => void changeMany(records, (r) => forget(r.id));
    return [
      ...(only
        ? [
            {
              label: t("dashboard.openOne"),
              onSelect: ready
                ? () => void openRepository(only.path)
                : undefined,
            },
            {
              label: t("dashboard.copyPath"),
              onSelect: () => void navigator.clipboard.writeText(only.path),
            },
          ]
        : []),
      {
        label: t("dashboard.fetch"),
        separatorBefore: Boolean(only),
        onSelect: ready && some ? () => void fetchMany(records) : undefined,
      },
      {
        label: t("toolbar.pull"),
        children:
          ready && some
            ? PULL_MODES.map((mode) => ({
                label: t(`sync.pullModes.${mode}`),
                onSelect: () => void pullMany(records, mode),
              }))
            : undefined,
      },
      {
        label: t(
          allFavorite
            ? "dashboard.favorites.remove"
            : "dashboard.favorites.add",
        ),
        separatorBefore: true,
        onSelect: some
          ? () =>
              void changeMany(records, (r) => setFavorite(r.id, !allFavorite))
          : undefined,
      },
      {
        label: t("dashboard.groups.moveTo"),
        children: some
          ? [
              ...groups.map((group) => ({
                label: group.name,
                onSelect: records.every((r) => r.groupId === group.id)
                  ? undefined
                  : () =>
                      void changeMany(records, (r) => setGroup(r.id, group.id)),
              })),
              {
                label: t("dashboard.groups.none"),
                separatorBefore: groups.length > 0,
                onSelect: records.every((r) => r.groupId === null)
                  ? undefined
                  : () => void changeMany(records, (r) => setGroup(r.id, null)),
              },
              {
                label: t("dashboard.groups.newEllipsis"),
                onSelect: () => {
                  onDialog({ kind: "name", group: null, move: records });
                },
              },
            ]
          : undefined,
      },
      ...(profiles.length > 1
        ? [
            {
              label: t("profiles.moveTo"),
              children: some
                ? profiles
                    .filter((p) => p.id !== active)
                    .map((p) => ({
                      label: profileName(p),
                      onSelect: () =>
                        void changeMany(records, (r) => moveToProfile(r, p.id)),
                    }))
                : undefined,
            },
          ]
        : []),
      {
        label: t("dashboard.removeShort"),
        danger: true,
        separatorBefore: true,
        onSelect: only
          ? removeAll
          : some
            ? () => {
                ask({
                  title: t("dashboard.removeMany", { count: records.length }),
                  text: t("dashboard.removeManyText"),
                  confirm: t("dashboard.removeShort"),
                  danger: true,
                  run: removeAll,
                });
              }
            : undefined,
      },
    ];
  };
}

function Section({
  section,
  collapsed,
  onToggle,
  selected,
  onSelect,
  openPaths,
  menuFor,
  onDialog,
  ask,
}: {
  section: DashboardSection;
  collapsed: boolean;
  onToggle: () => void;
  selected: ReadonlySet<number>;
  onSelect: (ids: number[], selected: boolean) => void;
  openPaths: ReadonlySet<string>;
  menuFor: (records: RepositoryRecord[]) => MenuItem[];
  onDialog: (dialog: GroupDialog) => void;
  ask: (question: Question) => void;
}) {
  const { t } = useTranslation();
  const ready = useGit(gitReady);
  const { kind, group, records } = section;
  const [menu, setMenu] = useState<(Place & { items: MenuItem[] }) | null>(
    null,
  );
  const { forget, clearRecent } = useRepositories.getState();
  // Nothing of a folded section counts as chosen: it cannot be seen.
  const chosen = collapsed ? [] : records.filter((r) => selected.has(r.id));
  const targets = chosen.length > 0 ? chosen : records;
  const closed = targets.filter((r) => !openPaths.has(r.path));
  const title = group?.name ?? t(`dashboard.sections.${kind}`);

  const openAll = () => {
    if (closed.length <= MANY_TABS) openMany(closed);
    else
      ask({
        title: t("dashboard.openMany", { count: closed.length }),
        text: t("dashboard.openManyText"),
        confirm: t("dashboard.openManyConfirm"),
        run: () => {
          openMany(closed);
        },
      });
  };
  const below = (element: HTMLElement): Place => {
    const box = element.getBoundingClientRect();
    return { x: box.left, y: box.bottom };
  };
  const removal = (record: RepositoryRecord) => {
    if (kind === "open")
      return {
        label: t("tabs.close", { name: record.name }),
        run: () => {
          const tab = useTabs
            .getState()
            .tabs.find((each) => each.path === record.path);
          if (tab) requestCloseTab(tab.id);
        },
      };
    if (kind === "recent")
      return {
        label: t("dashboard.recentRemove", { name: record.name }),
        run: () =>
          void clearRecent([record.id]).catch(report("dashboard.groups.failed")),
      };
    return {
      label: t("dashboard.remove", { name: record.name }),
      run: () =>
        void forget(record.id).catch(report("dashboard.removeFailed")),
    };
  };
  const action = "size-7 text-fg";
  return (
    <section className="mb-1.5">
      <div
        className={`flex h-10 items-center gap-1 rounded-sm bg-surface pr-2 ${collapsed ? "" : "mb-1.5 bg-raised"}`}
      >
        <button
          type="button"
          aria-expanded={!collapsed}
          className="flex h-full min-w-0 flex-1 items-center gap-2 pl-3 text-left font-semibold"
          onClick={onToggle}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
          <span className="truncate">{title}</span>
          <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-normal text-muted">
            {records.length}
          </span>
        </button>
        {chosen.length > 0 ? (
          <Button
            onClick={() => {
              onSelect(
                chosen.map((r) => r.id),
                false,
              );
            }}
          >
            {t("dashboard.selected", { count: chosen.length })}
            <X size={12} />
          </Button>
        ) : null}
        {kind === "open" && records.length > 0 ? (
          <Button
            onClick={() => {
              if (targets.length === 1) closeMany(targets);
              else
                ask({
                  title: t("dashboard.closeTabs", { count: targets.length }),
                  text: t("tabs.confirmClose.text"),
                  confirm: t("dashboard.closeTabsConfirm"),
                  run: () => {
                    closeMany(targets);
                  },
                });
            }}
          >
            <X size={13} />
            {t(
              chosen.length > 0
                ? "dashboard.closeSelected"
                : "dashboard.closeAll",
            )}
          </Button>
        ) : null}
        {kind === "recent" && records.length > 0 ? (
          <Button
            onClick={() =>
              void clearRecent(targets.map((r) => r.id)).catch(
                report("dashboard.groups.failed"),
              )
            }
          >
            <X size={13} />
            {t(
              chosen.length > 0
                ? "dashboard.clearSelected"
                : "dashboard.clearRecent",
            )}
          </Button>
        ) : null}
        <IconButton
          label={t("dashboard.fetchMany", { count: targets.length })}
          className={action}
          disabled={!ready || records.length === 0}
          onClick={() => void fetchMany(targets)}
        >
          <RefreshCw size={14} />
        </IconButton>
        <IconButton
          label={t("dashboard.pullMany", { count: targets.length })}
          className={`${action} w-auto gap-0.5 px-1`}
          disabled={!ready || records.length === 0}
          aria-haspopup="menu"
          onClick={(event) => {
            setMenu({
              ...below(event.currentTarget),
              items: PULL_MODES.map((mode) => ({
                label: t(`sync.pullModes.${mode}`),
                onSelect: () => void pullMany(targets, mode),
              })),
            });
          }}
        >
          <ArrowDownToLine size={15} />
          <ChevronDown size={11} />
        </IconButton>
        {kind === "open" ? null : (
          <IconButton
            label={t("dashboard.openAllInTabs", { count: closed.length })}
            className={action}
            disabled={!ready || closed.length === 0}
            onClick={openAll}
          >
            <SquareArrowOutUpRight size={14} />
          </IconButton>
        )}
        <IconButton
          label={t("dashboard.more")}
          className={action}
          aria-haspopup="menu"
          onClick={(event) => {
            const all = records.length > 0 && chosen.length === records.length;
            setMenu({
              ...below(event.currentTarget),
              items: [
                {
                  label: t(
                    all ? "dashboard.selectNone" : "dashboard.selectAll",
                  ),
                  onSelect:
                    records.length > 0
                      ? () => {
                          if (collapsed) onToggle();
                          onSelect(
                            records.map((r) => r.id),
                            !all,
                          );
                        }
                      : undefined,
                },
                ...(group
                  ? [
                      {
                        label: t("dashboard.groups.rename"),
                        onSelect: () => {
                          onDialog({ kind: "name", group, move: [] });
                        },
                      },
                      {
                        label: t("dashboard.groups.delete"),
                        danger: true,
                        onSelect: () => {
                          onDialog({ kind: "delete", group });
                        },
                      },
                    ]
                  : []),
                // The rest acts on what was chosen with the checkboxes only.
                ...menuFor(chosen).map((item, index) =>
                  index === 0 ? { ...item, separatorBefore: true } : item,
                ),
              ],
            });
          }}
        >
          <MoreVertical size={15} />
        </IconButton>
      </div>
      {collapsed ? null : records.length === 0 ? (
        <p className="px-9 py-2 text-xs text-muted">
          {t(`dashboard.emptySection.${kind}`)}
        </p>
      ) : (
        <ul>
          {records.map((record) => (
            <RepositoryRow
              key={record.id}
              record={record}
              selected={selected.has(record.id)}
              open={openPaths.has(record.path)}
              remove={removal(record)}
              onSelect={(value) => {
                onSelect([record.id], value);
              }}
              onMenu={(place) => {
                setMenu({ ...place, items: menuFor([record]) });
              }}
            />
          ))}
        </ul>
      )}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          onClose={() => {
            setMenu(null);
          }}
        />
      ) : null}
    </section>
  );
}

/** The repositories of the profile in use, in sections (DASH-1..8). */
export function Dashboard() {
  const { t } = useTranslation();
  const records = useRepositories((state) => state.records);
  const groups = useRepositories((state) => state.groups);
  const summaries = useRepositories((state) => state.summaries);
  const refreshSummaries = useRepositories((state) => state.refreshSummaries);
  const tabs = useTabs((state) => state.tabs);
  const ready = useGit(gitReady);
  const folded = useSettings((state) => state.dashboardCollapsed);
  const wip = useSettings((state) => state.dashboardWip);
  const update = useSettings((state) => state.update);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [dialog, setDialog] = useState<GroupDialog | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const menuFor = useRepositoryMenu(setDialog, setQuestion);

  const openPaths = useMemo(() => new Set(tabs.map((tab) => tab.path)), [tabs]);
  const sections = useMemo(
    () => dashboardSections(records, groups, openPaths),
    [records, groups, openPaths],
  );
  const searching = query.trim() !== "";
  const found = searching
    ? (sections.find((s) => s.kind === "all")?.records ?? []).filter((r) => {
        const summary = summaries[r.path];
        return matches(
          r,
          summary?.status === "ready" ? summary.data.owner : null,
          query,
        );
      })
    : [];
  const shown: DashboardSection[] = searching
    ? [{ key: "found", kind: "found", group: null, records: found }]
    : sections;

  // Only what can be seen is read: a long list stays cheap while folded.
  const visible = [
    ...new Set(
      shown
        .filter((s) => searching || !isCollapsed(s, folded))
        .flatMap((s) => s.records.map((r) => r.path)),
    ),
  ]
    .sort()
    .join("\n");
  useEffect(() => {
    if (ready && visible) refreshSummaries(visible.split("\n"));
  }, [ready, visible, wip, refreshSummaries]);

  const foldAll = (value: boolean) => {
    update({
      dashboardCollapsed: Object.fromEntries(
        sections.map((s) => [s.key, value]),
      ),
    });
  };
  const select = (ids: number[], value: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids)
        if (value) next.add(id);
        else next.delete(id);
      return next;
    });
  };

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
      <div className="flex min-h-0 w-full flex-1 flex-col gap-4 px-6 pt-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-lg font-semibold">
            {t("dashboard.title")}
          </h1>
          <RepositoryActions />
          <Button
            className="border border-subtle"
            onClick={() => {
              setDialog({ kind: "name", group: null, move: [] });
            }}
          >
            <FolderPlus size={14} />
            {t("dashboard.groups.newEllipsis")}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button
            disabled={searching}
            onClick={() => {
              foldAll(true);
            }}
          >
            <ChevronsDownUp size={14} />
            {t("dashboard.collapse")}
          </Button>
          <Button
            disabled={searching}
            onClick={() => {
              foldAll(false);
            }}
          >
            <ChevronsUpDown size={14} />
            {t("dashboard.expand")}
          </Button>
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
          <label
            className="flex items-center gap-2 px-2 text-xs"
            title={t("dashboard.wipHint")}
          >
            <input
              type="checkbox"
              checked={wip}
              onChange={(event) => {
                update({ dashboardWip: event.target.checked });
              }}
            />
            {t("dashboard.wip")}
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-6">
          {searching && found.length === 0 ? (
            <p className="py-8 text-center text-muted">
              {t("dashboard.noMatches")}
            </p>
          ) : (
            shown.map((section) => {
              const collapsed = !searching && isCollapsed(section, folded);
              return (
                <Section
                  key={section.key}
                  section={section}
                  collapsed={collapsed}
                  onToggle={() => {
                    if (!searching)
                      update({
                        dashboardCollapsed: {
                          ...folded,
                          [section.key]: !collapsed,
                        },
                      });
                  }}
                  selected={selected}
                  onSelect={select}
                  openPaths={openPaths}
                  menuFor={menuFor}
                  onDialog={setDialog}
                  ask={setQuestion}
                />
              );
            })
          )}
        </div>
      </div>
      {question ? (
        <ConfirmDialog
          title={question.title}
          confirmLabel={question.confirm}
          danger={question.danger}
          onCancel={() => {
            setQuestion(null);
          }}
          onConfirm={() => {
            setQuestion(null);
            question.run();
          }}
        >
          <p>{question.text}</p>
        </ConfirmDialog>
      ) : null}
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
