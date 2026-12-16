import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  GitBranch,
  Plus,
  Search,
  Tag,
  Archive,
  Bot,
  House,
  Lock,
  MoreVertical,
  TreeDeciduous,
  List,
  Loader2,
  GitPullRequest,
  Laptop,
  ListTodo,
  Workflow,
  Rocket,
  type LucideIcon,
} from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { formatDateTime } from "../../utils/time";

import { activateRef, refMenuItems } from "../branches/refMenu";
import { syncActions } from "../../app/syncActions";
import { useSyncDialogs } from "../../stores/syncDialogs";
import { ContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { useHoverTip } from "../../components/ui/hoverTip";
import { MergeRequestList } from "../merge-requests/MergeRequestList";
import { IssueList } from "../issues/IssueList";
import { PipelineList } from "../pipelines/PipelineList";
import { ReleaseList } from "../releases/ReleaseList";
import { useIssues } from "../../stores/issues";
import { useMergeRequests } from "../../stores/mergeRequests";
import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { useGraph } from "../../stores/graph";
import { notifyInfo } from "../../stores/notifications";
import { branchesInOtherWorktrees, useRepoState } from "../../stores/repoState";
import { type RepoTab, SECTIONS, type SectionId } from "../../stores/tabs";
import type { RefInfo } from "../../types/generated/RefInfo";
import type { StashEntry } from "../../types/generated/StashEntry";
import { stashActions, stashName } from "../../app/stashActions";
import { useStashDialogs } from "../../stores/stashDialogs";
import { useWorktreeDialogs } from "../../stores/worktreeDialogs";
import { useAgents } from "../../stores/agents";
import { AgentsPanel } from "../agents/AgentsPanel";
import { useHosting } from "../../stores/hosting";
import { HostingAvatar } from "../hosting/HostingAvatar";
import { ProviderIcon } from "../hosting/ProviderIcon";
import { providerOptions } from "../hosting/useHostingT";
import { capabilities } from "../hosting/providers";
import { useLinkedProvider } from "../../stores/hosting";
import { openRepository } from "../../app/repositoryActions";
import { staging } from "../../app/stagingActions";
import { ipc, toAppError } from "../../services/ipc";
import { reportError } from "../../stores/notifications";
import type { Worktree } from "../../types/generated/Worktree";
import { useSettings } from "../../stores/settings";
import { REFS_SECTION_LIMITS, clamp } from "../../stores/settingsModel";
import { beginDrag } from "../../utils/drag";

/** The icon of each section header, as in the reference. */
const SECTION_ICONS: Record<SectionId, LucideIcon> = {
  local: Laptop,
  remote: Cloud,
  tags: Tag,
  stashes: Archive,
  worktrees: TreeDeciduous,
  mergeRequests: GitPullRequest,
  pipelines: Workflow,
  releases: Rocket,
  issues: ListTodo,
};

/**
 * A remote's icon: the GitLab project's avatar for the linked remote, the
 * GitLab mark for other remotes on a connected instance, else a cloud.
 */
function RemoteIcon({ path, remote }: { path: string; remote: string }) {
  const gitlab = useHosting((state) => state.repos[path]);
  if (gitlab?.link?.remote === remote)
    return (
      <HostingAvatar
        account={gitlab.link.accountId}
        url={gitlab.link.project.avatarUrl}
        seed={gitlab.link.project.pathWithNamespace}
        size={12}
      />
    );
  const hosted = gitlab?.remotes.find((entry) => entry.name === remote);
  if (hosted) return <ProviderIcon provider={hosted.provider} size={12} />;
  return <Cloud size={12} />;
}

/** Sections whose content arrives in a later phase. */
const LATER: Partial<Record<SectionId, number>> = {};

interface RefItemProps {
  path: string;
  entry: RefInfo;
  label: string;
  indent: number;
  /** Chosen in this list and still the selected commit in the graph. */
  selected: boolean;
  onChoose: (fullName: string) => void;
  /** Double click: switch to the branch. */
  onActivate: (info: RefInfo) => void;
  onMenu: (x: number, y: number, info: RefInfo) => void;
}

/** The checked-out branch is marked with a green box instead of the branch icon. */
function CurrentMark() {
  return (
    <span className="flex size-3.5 shrink-0 items-center justify-center rounded-sm bg-success text-canvas">
      <Check size={10} strokeWidth={3.5} />
    </span>
  );
}

function RefItem({
  path,
  entry: info,
  label,
  indent,
  selected,
  onChoose,
  onActivate,
  onMenu,
}: RefItemProps) {
  const { t } = useTranslation();
  const revealCommit = useGraph((state) => state.revealCommit);
  const worktree = useRepoState((state) =>
    info.kind === "local"
      ? (branchesInOtherWorktrees(state.repos[path]?.worktrees).get(
          info.name,
        ) ?? null)
      : null,
  );
  const Icon = info.kind === "tag" ? Tag : GitBranch;
  const background = selected
    ? "bg-selection"
    : info.isHead
      ? "bg-success/20 hover:bg-success/30"
      : "hover:bg-raised";
  const tracking = info.upstreamGone
    ? t("refs.gone")
    : info.ahead || info.behind
      ? `${info.ahead ? `↑${String(info.ahead)}` : ""}${info.behind ? `↓${String(info.behind)}` : ""}`
      : null;
  return (
    <li>
      <button
        type="button"
        aria-current={info.isHead ? "true" : undefined}
        aria-pressed={selected}
        className={`flex h-6 w-full items-center gap-1.5 pr-2 text-left text-xs text-fg ${background} ${info.isHead ? "font-semibold" : ""}`}
        style={{ paddingLeft: indent }}
        title={[
          info.fullName,
          info.upstream ? t("refs.upstream", { name: info.upstream }) : null,
          worktree ? t("worktrees.inWorktree", { folder: worktree }) : null,
        ]
          .filter(Boolean)
          .join("\n")}
        onContextMenu={(event) => {
          event.preventDefault();
          onMenu(event.clientX, event.clientY, info);
        }}
        onDoubleClick={() => {
          onActivate(info);
        }}
        onClick={() => {
          onChoose(info.fullName);
          void revealCommit(path, info.oid).then((found) => {
            if (!found) notifyInfo(t("refs.notInGraph", { name: info.name }));
            // A branch brings its line forward in the graph, as in the reference.
            else if (info.kind !== "tag")
              useGraph.getState().focusBranch(path, info.oid);
          });
        }}
      >
        {info.isHead ? (
          <CurrentMark />
        ) : (
          <Icon size={12} className="shrink-0 text-muted" />
        )}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {worktree ? (
          <TreeDeciduous size={12} className="shrink-0 text-accent" />
        ) : null}
        {tracking ? (
          <span className="shrink-0 text-muted">{tracking}</span>
        ) : null}
      </button>
    </li>
  );
}

/**
 * The bottom edge of a left panel section: dragging sets its height, a double
 * click gives it back its automatic height.
 */
function SectionResizer({
  label,
  section,
  onPreview,
  onCommit,
}: {
  label: string;
  section: () => HTMLElement | null;
  onPreview: (height: number) => void;
  onCommit: (height: number | null) => void;
}) {
  const drag = useRef<{
    startY: number;
    start: number;
    current: number;
    end: () => void;
  } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      title={label}
      className="group absolute inset-x-0 -bottom-1.5 z-10 h-3 cursor-row-resize touch-none"
      onPointerDown={(event) => {
        const element = section();
        if (event.button !== 0 || !element) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const start = element.getBoundingClientRect().height;
        // The edge follows the pointer: height = pointer - top of the section.
        const box = element.getBoundingClientRect();
        drag.current = {
          startY: box.top + (event.clientY - box.bottom),
          start,
          current: start,
          end: beginDrag("row-resize"),
        };
      }}
      onPointerMove={(event) => {
        const state = drag.current;
        if (!state) return;
        // startY holds the section top, corrected by where the edge was grabbed.
        state.current = clamp(
          event.clientY - state.startY,
          REFS_SECTION_LIMITS,
        );
        onPreview(state.current);
      }}
      onPointerUp={() => {
        const state = drag.current;
        drag.current = null;
        if (!state) return;
        state.end();
        if (state.current !== state.start) onCommit(Math.round(state.current));
      }}
      onDoubleClick={() => {
        onCommit(null);
      }}
    >
      <div className="mx-auto mt-[5px] h-0.5 w-full bg-transparent transition-colors group-hover:bg-accent" />
    </div>
  );
}

/** Left panel: branches, remote branches, tags and later sections (REF-2). */
export function RefsPanel({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const linkedProvider = useLinkedProvider(tab.path);
  const refsCollapsed = useSettings((state) => state.refsCollapsed);
  const refsMode = useSettings((state) => state.refsMode);
  const activeAgents = useAgents(
    (state) =>
      Object.values(state.sessions).filter(
        (s) => s && (s.state === "thinking" || s.state === "starting"),
      ).length,
  );
  const refsHeights = useSettings((state) => state.refsHeights);
  const updateSettings = useSettings((state) => state.update);
  const previewSettings = useSettings((state) => state.preview);
  const sectionRefs = useRef<Partial<Record<SectionId, HTMLElement | null>>>(
    {},
  );
  const refs = useGraph((state) => state.graphs[tab.path]?.info?.refs);
  const remotes = useRepoState((state) => state.repos[tab.path]?.remotes);
  const stashes = useRepoState((state) => state.repos[tab.path]?.stashes);
  const worktrees = useRepoState((state) => state.repos[tab.path]?.worktrees);
  const issueCount = useIssues((state) => {
    const list = state.lists[tab.path];
    return list ? (list.total ?? list.items.length) : undefined;
  });
  // GitLab may leave out the total (large lists); the loaded ones count then.
  const mergeRequestCount = useMergeRequests((state) => {
    const list = state.lists[tab.path];
    return list ? (list.total ?? list.items.length) : undefined;
  });
  const openWorktree = useWorktreeDialogs((state) => state.open);
  const [worktreeMenu, setWorktreeMenu] = useState<{
    x: number;
    y: number;
    worktree: Worktree;
  } | null>(null);
  const selectCommit = useGraph((state) => state.select);
  const openStash = useStashDialogs((state) => state.open);
  const [stashMenu, setStashMenu] = useState<{
    x: number;
    y: number;
    entry: StashEntry;
  } | null>(null);
  const [filter, setFilter] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const selectedCommit = useGraph(
    (state) => state.graphs[tab.path]?.selected?.key,
  );
  /** The chosen branch stays highlighted while its commit is the selected one. */
  const [menu, setMenu] = useState<
    | { x: number; y: number; info: RefInfo }
    | { x: number; y: number; remote: string }
    | null
  >(null);
  const openSync = useSyncDialogs((state) => state.open);

  const remoteMenu = (remote: string): MenuItem[] => [
    {
      label: t("sync.menu.fetch"),
      onSelect: () => void syncActions.fetch(tab.path, remote),
    },
    {
      label: t("sync.menu.edit"),
      separatorBefore: true,
      onSelect: () => {
        openSync(tab.path, { kind: "remote", name: remote });
      },
    },
    {
      label: t("sync.menu.remove"),
      onSelect: () => {
        openSync(tab.path, { kind: "removeRemote", name: remote });
      },
    },
    {
      label: t("sync.menu.add"),
      separatorBefore: true,
      onSelect: () => {
        openSync(tab.path, { kind: "remote", name: null });
      },
    },
  ];

  const activate = (info: RefInfo) => {
    activateRef(tab.path, info);
  };
  const menuItems = (info: RefInfo): MenuItem[] => refMenuItems(tab.path, info);

  const itemProps = (ref: RefInfo) => ({
    selected: chosen === ref.fullName && selectedCommit === ref.oid,
    onChoose: setChosen,
    onActivate: activate,
    onMenu: (x: number, y: number, info: RefInfo) => {
      setMenu({ x, y, info });
    },
  });

  const visible = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase();
    return (refs ?? []).filter(
      (r) => !needle || r.name.toLocaleLowerCase().includes(needle),
    );
  }, [refs, filter]);

  const of = (kind: RefInfo["kind"]) => visible.filter((r) => r.kind === kind);

  const remoteContent = () => {
    const names = remotes?.map((r) => r.name) ?? [];
    const branches = of("remote");
    const add = (
      <button
        type="button"
        className="flex h-6 items-center gap-1.5 pl-7 text-xs text-muted hover:text-fg"
        onClick={() => {
          openSync(tab.path, { kind: "remote", name: null });
        }}
      >
        <Plus size={12} />
        {t("sync.menu.add")}
      </button>
    );
    if (names.length === 0)
      return (
        <div className="pb-2">
          <p className="px-7 pb-1 text-xs text-muted">
            {t("workspace.noRemotes")}
          </p>
          {add}
        </div>
      );
    return (
      <>
        <ul className="pb-1">
          {names.map((remote) => {
            const own = branches.filter((b) => b.remote === remote);
            return (
              <li key={remote}>
                <div
                  className="flex h-6 items-center gap-1.5 pl-7 text-xs text-muted hover:bg-raised"
                  title={
                    remotes?.find((r) => r.name === remote)?.fetchUrl ?? ""
                  }
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu({ x: event.clientX, y: event.clientY, remote });
                  }}
                >
                  <RemoteIcon path={tab.path} remote={remote} />
                  <span className="truncate">{remote}</span>
                </div>
                <ul>
                  {own.map((ref) => (
                    <RefItem
                      key={ref.fullName}
                      path={tab.path}
                      entry={ref}
                      label={ref.name.slice(remote.length + 1)}
                      indent={44}
                      {...itemProps(ref)}
                    />
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
        {add}
      </>
    );
  };

  const list = (kind: RefInfo["kind"]) => {
    const items = of(kind);
    if (!refs)
      return (
        <p className="px-7 pb-2 text-xs text-muted">{t("common.loading")}</p>
      );
    if (items.length === 0)
      return <p className="px-7 pb-2 text-xs text-muted">{t("refs.none")}</p>;
    return (
      <ul className="pb-1">
        {items.map((ref) => (
          <RefItem
            key={ref.fullName}
            path={tab.path}
            entry={ref}
            label={ref.name}
            indent={28}
            {...itemProps(ref)}
          />
        ))}
      </ul>
    );
  };

  const stashList = () => {
    const needle = filter.trim().toLocaleLowerCase();
    const items = (stashes ?? []).filter(
      (s) => !needle || s.message.toLocaleLowerCase().includes(needle),
    );
    if (!stashes)
      return (
        <p className="px-7 pb-2 text-xs text-muted">{t("common.loading")}</p>
      );
    if (items.length === 0)
      return <p className="px-7 pb-2 text-xs text-muted">{t("refs.none")}</p>;
    return (
      <ul className="pb-1">
        {items.map((entry) => (
          <li key={entry.oid}>
            <button
              type="button"
              aria-pressed={selectedCommit === entry.oid}
              className={`flex h-6 w-full items-center gap-1.5 pl-7 pr-2 text-left text-xs text-fg ${selectedCommit === entry.oid ? "bg-selection" : "hover:bg-raised"}`}
              title={[
                entry.message,
                entry.branch
                  ? t("stash.onBranch", { branch: entry.branch })
                  : null,
                formatDateTime(entry.time, i18n.language),
              ]
                .filter(Boolean)
                .join("\n")}
              onClick={() => {
                // Shows the stash's changes in the right panel (STASH-4).
                selectCommit(tab.path, entry.oid, null);
              }}
              onDoubleClick={() => void stashActions.apply(tab.path, entry)}
              onContextMenu={(event) => {
                event.preventDefault();
                setStashMenu({ x: event.clientX, y: event.clientY, entry });
              }}
            >
              <Archive size={12} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">
                {stashName(entry)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  };

  const folderName = (w: Worktree) =>
    w.path.split("/").filter(Boolean).pop() ?? w.path;

  const worktreeList = () => {
    const needle = filter.trim().toLocaleLowerCase();
    const items = (worktrees ?? []).filter(
      (w) =>
        !needle ||
        w.path.toLocaleLowerCase().includes(needle) ||
        (w.branch ?? "").toLocaleLowerCase().includes(needle),
    );
    const add = (
      <button
        type="button"
        className="flex h-6 items-center gap-1.5 pl-7 text-xs text-muted hover:text-fg"
        onClick={() => {
          openWorktree(tab.path, { kind: "create", branch: null });
        }}
      >
        <Plus size={12} />
        {t("worktrees.add")}
      </button>
    );
    if (!worktrees)
      return (
        <p className="px-7 pb-2 text-xs text-muted">{t("common.loading")}</p>
      );
    return (
      <ul className="pb-1">
        {items.map((w) => (
          <WorktreeItem
            key={w.path}
            worktree={w}
            folder={folderName(w)}
            onMenu={(x, y) => {
              setWorktreeMenu({ x, y, worktree: w });
            }}
          />
        ))}
        <li>{add}</li>
      </ul>
    );
  };

  const worktreeMenuItems = (w: Worktree): MenuItem[] => [
    {
      label: t("worktrees.menu.open"),
      onSelect:
        w.current || w.prunable ? undefined : () => void openRepository(w.path),
    },
    {
      label: t("worktrees.menu.copyPath"),
      onSelect: () => {
        staging.copyText(w.path, t("worktrees.pathCopied"));
      },
    },
    {
      label: t("worktrees.menu.prune"),
      separatorBefore: true,
      onSelect: w.prunable
        ? () =>
            void ipc
              .worktreePrune(tab.path)
              .catch((error: unknown) => {
                reportError(toAppError(error), t("worktrees.failedPrune"));
              })
              .finally(() => void useRepoState.getState().refresh(tab.path))
        : undefined,
    },
    {
      label: t("worktrees.menu.remove"),
      danger: true,
      onSelect:
        w.main || w.current || w.prunable
          ? undefined
          : () => {
              openWorktree(tab.path, { kind: "remove", worktree: w });
            },
    },
  ];

  const stashMenuItems = (entry: StashEntry): MenuItem[] => [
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
        openStash(tab.path, { kind: "drop", entry });
      },
    },
  ];

  const content = (section: SectionId): ReactNode => {
    const phase = LATER[section];
    if (phase !== undefined)
      return (
        <p className="px-7 pb-3 text-xs text-muted">
          {t("common.unavailable", { phase })}
        </p>
      );
    if (section === "remote") return remoteContent();
    if (section === "stashes") return stashList();
    if (section === "worktrees") return worktreeList();
    if (section === "mergeRequests")
      return <MergeRequestList path={tab.path} filter={filter} />;
    if (section === "issues")
      return <IssueList path={tab.path} filter={filter} />;
    if (section === "pipelines")
      return <PipelineList path={tab.path} filter={filter} />;
    if (section === "releases")
      return <ReleaseList path={tab.path} filter={filter} />;
    return list(section === "local" ? "local" : "tag");
  };

  const count = (section: SectionId): number | null => {
    if (!refs) return null;
    if (section === "local") return of("local").length;
    if (section === "remote") return of("remote").length;
    if (section === "tags") return of("tag").length;
    if (section === "stashes") return stashes?.length ?? null;
    if (section === "worktrees") return worktrees?.length ?? null;
    if (section === "mergeRequests") return mergeRequestCount ?? null;
    if (section === "issues") return issueCount ?? null;
    return null;
  };

  return (
    <nav aria-label={t("workspace.refs")} className="flex h-full flex-col">
      {/* As in the reference: the branch list, or worktrees with their agents. */}
      <div
        role="tablist"
        className="mx-2 mt-2 flex shrink-0 overflow-hidden rounded border border-subtle text-xs"
      >
        {(["list", "agents"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            role="tab"
            aria-selected={refsMode === mode}
            className={`flex h-7 flex-1 items-center justify-center gap-1.5 ${refsMode === mode ? "bg-accent/20 text-fg" : "text-muted hover:bg-raised hover:text-fg"}`}
            onClick={() => {
              updateSettings({ refsMode: mode });
            }}
          >
            {mode === "list" ? <List size={13} /> : <Bot size={13} />}
            {t(`agents.mode.${mode}`)}
            {mode === "agents" && activeAgents > 0 ? (
              <Loader2 size={11} className="animate-spin text-accent" />
            ) : null}
          </button>
        ))}
      </div>
      {refsMode === "agents" ? (
        <div className="mt-2 flex min-h-0 flex-1 flex-col">
          <AgentsPanel path={tab.path} />
        </div>
      ) : (
        <>
          <label className="m-2 flex h-7 shrink-0 items-center gap-1.5 rounded border border-subtle bg-raised px-2 focus-within:border-accent">
            <Search size={12} className="text-muted" />
            <input
              type="search"
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted"
              placeholder={t("refs.filter")}
              aria-label={t("refs.filter")}
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
              }}
            />
          </label>
          {/* As in the reference, open sections share the height and scroll
          inside. A short list keeps its size, long ones give up space first
          (flex-shrink by content). A section the user sized keeps that size;
          when everything does not fit, the panel itself scrolls. */}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {SECTIONS.filter(
              (section) =>
                section !== "releases" ||
                capabilities(linkedProvider ?? "gitlab").releases,
            ).map((section) => {
              const collapsed = refsCollapsed[section] ?? false;
              const phase = LATER[section];
              const n = count(section);
              const long = !collapsed && (n ?? 0) > 4;
              const height = long ? refsHeights[section] : undefined;
              return (
                <section
                  key={section}
                  ref={(element) => {
                    sectionRefs.current[section] = element;
                  }}
                  className={`relative flex min-h-0 flex-col border-t border-subtle ${long ? "min-h-24 shrink" : "shrink-0"}`}
                  // A chosen height is kept, so dragging the edge always moves it:
                  // other sections cannot always give room (their headers and
                  // short lists do not shrink).
                  style={
                    height !== undefined
                      ? { flexBasis: height, flexGrow: 0, flexShrink: 0 }
                      : undefined
                  }
                >
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    className="flex h-8 w-full shrink-0 items-center gap-1.5 px-2 text-left text-xs font-semibold uppercase tracking-wide text-muted hover:text-fg"
                    onClick={() => {
                      updateSettings({
                        refsCollapsed: {
                          ...refsCollapsed,
                          [section]: !collapsed,
                        },
                      });
                    }}
                  >
                    {collapsed ? (
                      <ChevronRight size={14} />
                    ) : (
                      <ChevronDown size={14} />
                    )}
                    {(() => {
                      const Icon = SECTION_ICONS[section];
                      return (
                        <Icon size={14} className="shrink-0" aria-hidden />
                      );
                    })()}
                    <span className="flex-1 truncate">
                      {t(
                        `workspace.sections.${section}`,
                        providerOptions(linkedProvider),
                      )}
                    </span>
                    {n !== null ? <span className="text-fg">{n}</span> : null}
                    {phase !== undefined ? <PhaseBadge phase={phase} /> : null}
                  </button>
                  {collapsed ? null : (
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      {content(section)}
                    </div>
                  )}
                  {long ? (
                    <SectionResizer
                      label={t("workspace.resizeSection")}
                      section={() => sectionRefs.current[section] ?? null}
                      onPreview={(value) => {
                        previewSettings({
                          refsHeights: { ...refsHeights, [section]: value },
                        });
                      }}
                      onCommit={(value) => {
                        const next = Object.fromEntries(
                          Object.entries(refsHeights).filter(
                            ([key]) => key !== section,
                          ),
                        );
                        updateSettings({
                          refsHeights:
                            value === null
                              ? next
                              : { ...next, [section]: value },
                        });
                      }}
                    />
                  ) : null}
                </section>
              );
            })}
          </div>
          {worktreeMenu ? (
            <ContextMenu
              x={worktreeMenu.x}
              y={worktreeMenu.y}
              items={worktreeMenuItems(worktreeMenu.worktree)}
              onClose={() => {
                setWorktreeMenu(null);
              }}
            />
          ) : null}
          {stashMenu ? (
            <ContextMenu
              x={stashMenu.x}
              y={stashMenu.y}
              items={stashMenuItems(stashMenu.entry)}
              onClose={() => {
                setStashMenu(null);
              }}
            />
          ) : null}
          {menu ? (
            <ContextMenu
              x={menu.x}
              y={menu.y}
              items={
                "remote" in menu
                  ? remoteMenu(menu.remote)
                  : menuItems(menu.info)
              }
              onClose={() => {
                setMenu(null);
              }}
            />
          ) : null}
        </>
      )}
    </nav>
  );
}

/**
 * One worktree in the left panel, as in the reference: a house for the main
 * worktree or a lock when locked, the branch, the folder after a tree, a dot
 * when there are uncommitted changes and a ⋮ menu on hover. The tip names the
 * working directory.
 */
function WorktreeItem({
  worktree: w,
  folder,
  onMenu,
}: {
  worktree: Worktree;
  folder: string;
  onMenu: (x: number, y: number) => void;
}) {
  const { t } = useTranslation();
  const hover = useHoverTip(
    [
      t("graph.worktreeFolder", { path: w.path }),
      w.main ? t("worktrees.main") : null,
      w.changes ? t("worktrees.changes", { count: w.changes }) : null,
      w.locked !== null
        ? w.locked
          ? `${t("worktrees.locked")}: ${w.locked}`
          : t("worktrees.locked")
        : null,
      w.prunable ? t("worktrees.missing") : null,
      w.current ? null : t("worktrees.openHint"),
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return (
    <li
      className={`group flex h-6 items-center gap-1.5 pl-7 pr-1 text-xs ${w.prunable ? "text-muted line-through" : "text-fg"} hover:bg-raised`}
      onMouseEnter={hover.show}
      onMouseLeave={hover.hide}
      onDoubleClick={() => {
        if (!w.current && !w.prunable) void openRepository(w.path);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        hover.hide();
        onMenu(event.clientX, event.clientY);
      }}
    >
      {w.locked !== null ? (
        <Lock
          size={12}
          className="shrink-0 text-muted"
          aria-label={t("worktrees.locked")}
        />
      ) : w.main ? (
        <House size={12} className="shrink-0 text-muted" />
      ) : (
        <span className="w-3 shrink-0" />
      )}
      <GitBranch
        size={12}
        className={`shrink-0 ${w.current ? "text-success" : "text-muted"}`}
      />
      <span
        className={`max-w-[50%] shrink-0 truncate ${w.current ? "font-semibold" : ""}`}
      >
        {w.branch ?? folder}
      </span>
      <TreeDeciduous size={12} className="shrink-0 text-muted" />
      <span className="min-w-0 flex-1 truncate text-muted">{folder}</span>
      {w.changes ? (
        <span
          className="size-2 shrink-0 rounded-full bg-accent"
          aria-label={t("worktrees.changes", { count: w.changes })}
        />
      ) : null}
      <button
        type="button"
        aria-label={t("agents.more")}
        className="invisible flex size-5 shrink-0 items-center justify-center rounded text-muted hover:bg-canvas hover:text-fg group-hover:visible"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          hover.hide();
          onMenu(box.left, box.bottom);
        }}
      >
        <MoreVertical size={13} />
      </button>
      {hover.tip}
    </li>
  );
}
