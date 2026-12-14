import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronRight,
  Command,
  Info,
  GitBranchPlus,
  PackageMinus,
  PackagePlus,
  PanelLeft,
  PanelRight,
  RefreshCw,
} from "lucide-react";
import type { ReactNode } from "react";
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
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="flex h-9 flex-col items-center justify-center gap-0.5 rounded px-2 text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
      onClick={onClick}
    >
      <span className="text-[11px]">{label}</span>
      {icon}
    </button>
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
        <PlannedAction
          label={t("toolbar.pull")}
          phase={4}
          icon={<ArrowDownToLine size={15} />}
        />
        <PlannedAction
          label={t("toolbar.push")}
          phase={4}
          icon={<ArrowUpFromLine size={15} />}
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
