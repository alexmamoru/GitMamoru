import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  ChevronRight,
  Command,
  Loader2,
  Info,
  GitBranchPlus,
  PackageMinus,
  PackagePlus,
  PanelLeft,
  PanelRight,
  RefreshCw,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../../components/ui/IconButton";
import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import { type RepoTab, useTabs } from "../../stores/tabs";
import { useUi } from "../../stores/ui";
import type { RepositorySnapshot } from "../../types/generated/RepositorySnapshot";
import { headLabel, shortOid } from "../../utils/git";
import { useBranchDialogs } from "../../stores/branchDialogs";
import { WORKING_TREE, useGraph } from "../../stores/graph";
import { syncActions, syncRunning } from "../../app/syncActions";
import { ContextMenu } from "../../components/ui/ContextMenu";
import type { PullMode } from "../../stores/settingsModel";
import { useTasks } from "../../stores/tasks";

/** A Git action that is not implemented yet: visible, disabled, labelled with its phase. */
function PlannedAction({
  label,
  phase,
  icon,
}: {
  label: string;
  phase: number;
  icon: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled
      className="flex h-9 cursor-not-allowed flex-col items-center justify-center gap-0.5 rounded px-2 text-muted opacity-60"
    >
      <span className="flex items-center gap-1 text-[11px]">
        {label}
        <PhaseBadge phase={phase} />
      </span>
      {icon}
    </button>
  );
}

/** A toolbar action with its label above the icon. */
function Action({
  label,
  icon,
  onClick,
  disabled,
  title,
  count,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  /** Commits waiting to be pulled or pushed, shown next to the icon. */
  count?: number;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      className="flex h-9 flex-col items-center justify-center gap-0.5 rounded px-2 text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
      onClick={onClick}
    >
      <span className="text-[11px]">{label}</span>
      <span className="flex items-center gap-1">
        {icon}
        {count ? (
          <span className="text-[10px] leading-none text-accent">{count}</span>
        ) : null}
      </span>
    </button>
  );
}

const PULL_MODES: PullMode[] = ["merge", "fastForwardOnly", "rebase"];

/** Pull with the configured mode; the arrow opens Fetch and the other modes. */
function PullAction({
  path,
  busy,
  behind,
}: {
  path: string;
  busy: boolean;
  behind: number;
}) {
  const { t } = useTranslation();
  const pullMode = useSettings((state) => state.pullMode);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div className="flex items-stretch">
      <Action
        label={t("toolbar.pull")}
        title={t(`sync.pullModes.${pullMode}`)}
        icon={
          busy ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <ArrowDownToLine size={15} />
          )
        }
        count={behind}
        disabled={busy}
        onClick={() => void syncActions.pull(path)}
      />
      <button
        type="button"
        aria-label={t("sync.pullMenu")}
        aria-haspopup="menu"
        disabled={busy}
        className="flex w-4 items-end justify-center rounded pb-1.5 text-muted hover:bg-raised hover:text-fg disabled:opacity-50"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setMenu({ x: box.left - 60, y: box.bottom + 2 });
        }}
      >
        <ChevronDown size={12} />
      </button>
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => {
            setMenu(null);
          }}
          items={[
            {
              label: t("sync.fetchAll"),
              onSelect: () => void syncActions.fetch(path),
            },
            ...PULL_MODES.map((mode, index) => ({
              label: `${t(`sync.pullModes.${mode}`)}${mode === pullMode ? " ✓" : ""}`,
              separatorBefore: index === 0,
              onSelect: () => void syncActions.pull(path, mode),
            })),
          ]}
        />
      ) : null}
    </div>
  );
}

function HeadInfo({ snapshot }: { snapshot: RepositorySnapshot }) {
  const { t } = useTranslation();
  const upstream = snapshot.upstream;
  return (
    <>
      <span
        className="truncate"
        title={snapshot.head.kind === "branch" ? snapshot.head.oid : undefined}
      >
        {headLabel(snapshot.head, t)}
      </span>
      {upstream ? (
        <span
          className="shrink-0 text-xs text-muted"
          title={
            upstream.gone
              ? t("repository.upstreamGone", { name: upstream.name })
              : upstream.name
          }
        >
          {upstream.gone
            ? t("repository.gone")
            : `↑${String(upstream.ahead)} ↓${String(upstream.behind)}`}
        </span>
      ) : null}
    </>
  );
}

export function Toolbar({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const { leftVisible, rightVisible, update } = useSettings();
  const setPaletteOpen = useUi((state) => state.setPaletteOpen);
  const view = useRepoState((state) => state.repos[tab.path]);
  const refresh = useRepoState((state) => state.refresh);
  const setCentre = useTabs((state) => state.setCentre);
  const overview = tab.ui.centre === "overview";
  const busy = useTasks((state) => syncRunning(state.running, tab.path));
  const upstream = view?.snapshot?.upstream;

  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2">
      <IconButton
        label={t("commands.items.toggleLeftPanel")}
        pressed={leftVisible}
        onClick={() => {
          update({ leftVisible: !leftVisible });
        }}
      >
        <PanelLeft size={15} />
      </IconButton>
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-semibold" title={tab.path}>
          {tab.name}
        </span>
        <ChevronRight size={14} className="shrink-0 text-muted" />
        {view?.snapshot ? <HeadInfo snapshot={view.snapshot} /> : null}
      </div>
      <div className="mx-auto flex items-center gap-1">
        <PullAction
          path={tab.path}
          busy={busy}
          behind={upstream?.behind ?? 0}
        />
        <Action
          label={t("toolbar.push")}
          icon={<ArrowUpFromLine size={15} />}
          count={upstream?.ahead ?? 0}
          disabled={busy}
          onClick={() => void syncActions.push(tab.path)}
        />
        <Action
          label={t("toolbar.branch")}
          icon={<GitBranchPlus size={15} />}
          onClick={() => {
            // From the commit selected in the graph, or from HEAD.
            const selected =
              useGraph.getState().graphs[tab.path]?.selected?.key;
            const commit =
              selected && selected !== WORKING_TREE ? selected : null;
            useBranchDialogs.getState().open(tab.path, {
              kind: "create",
              start: commit,
              startLabel: commit ? shortOid(commit) : null,
            });
          }}
        />
        <PlannedAction
          label={t("toolbar.stash")}
          phase={5}
          icon={<PackagePlus size={15} />}
        />
        <PlannedAction
          label={t("toolbar.pop")}
          phase={5}
          icon={<PackageMinus size={15} />}
        />
      </div>
      <IconButton
        label={t("commands.items.toggleOverview")}
        pressed={overview}
        onClick={() => {
          setCentre(tab.id, overview ? "graph" : "overview");
        }}
      >
        <Info size={15} />
      </IconButton>
      <IconButton
        label={`${t("commands.items.refresh")} (F5)`}
        disabled={view?.refreshing}
        onClick={() => void refresh(tab.path)}
      >
        <RefreshCw
          size={15}
          className={view?.refreshing ? "animate-spin" : undefined}
        />
      </IconButton>
      <IconButton
        label={`${t("commands.items.openPalette")} (Ctrl+P)`}
        onClick={() => {
          setPaletteOpen(true);
        }}
      >
        <Command size={15} />
      </IconButton>
      <IconButton
        label={t("commands.items.toggleRightPanel")}
        pressed={rightVisible}
        onClick={() => {
          update({ rightVisible: !rightVisible });
        }}
      >
        <PanelRight size={15} />
      </IconButton>
    </div>
  );
}
