import { ArrowDownToLine, ArrowUpFromLine, ChevronRight, Command, GitBranchPlus, PackageMinus, PackagePlus, PanelLeft, PanelRight } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../../components/ui/IconButton";
import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { useSettings } from "../../stores/settings";
import type { RepoTab } from "../../stores/tabs";
import { useUi } from "../../stores/ui";

/** A Git action that is not implemented yet: visible, disabled, labelled with its phase. */
function PlannedAction({ label, phase, icon }: { label: string; phase: number; icon: ReactNode }) {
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

export function Toolbar({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const { leftVisible, rightVisible, update } = useSettings();
  const setPaletteOpen = useUi((state) => state.setPaletteOpen);

  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2">
      <IconButton
        label={t("commands.items.toggleLeftPanel")}
        pressed={leftVisible}
        onClick={() => update({ leftVisible: !leftVisible })}
      >
        <PanelLeft size={15} />
      </IconButton>
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-semibold">{tab.name}</span>
        <ChevronRight size={14} className="shrink-0 text-muted" />
        <span className="truncate text-muted">{tab.branch ?? t("dashboard.noBranch")}</span>
      </div>
      <div className="mx-auto flex items-center gap-1">
        <PlannedAction label={t("toolbar.pull")} phase={4} icon={<ArrowDownToLine size={15} />} />
        <PlannedAction label={t("toolbar.push")} phase={4} icon={<ArrowUpFromLine size={15} />} />
        <PlannedAction label={t("toolbar.branch")} phase={4} icon={<GitBranchPlus size={15} />} />
        <PlannedAction label={t("toolbar.stash")} phase={5} icon={<PackagePlus size={15} />} />
        <PlannedAction label={t("toolbar.pop")} phase={5} icon={<PackageMinus size={15} />} />
      </div>
      <IconButton label={`${t("commands.items.openPalette")} (Ctrl+P)`} onClick={() => setPaletteOpen(true)}>
        <Command size={15} />
      </IconButton>
      <IconButton
        label={t("commands.items.toggleRightPanel")}
        pressed={rightVisible}
        onClick={() => update({ rightVisible: !rightVisible })}
      >
        <PanelRight size={15} />
      </IconButton>
    </div>
  );
}
