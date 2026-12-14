import { GitBranch, House, Plus, Settings, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../components/ui/IconButton";
import { type RepoTab, useTabs } from "../stores/tabs";
import { closeTab } from "./repositoryActions";

function Tab({ tab, active }: { tab: RepoTab; active: boolean }) {
  const { t } = useTranslation();
  const activate = useTabs((state) => state.activate);
  return (
    <div
      role="tab"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      title={tab.path}
      className={`group flex h-full max-w-72 shrink-0 cursor-default items-center gap-1.5 border-r border-subtle pl-3 pr-1 ${active ? "bg-canvas text-fg" : "text-muted hover:bg-raised hover:text-fg"}`}
      onClick={() => {
        activate(tab.id);
      }}
      onAuxClick={(event) => {
        if (event.button === 1) closeTab(tab.id);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") activate(tab.id);
      }}
    >
      <GitBranch size={13} className="shrink-0" />
      <span className="truncate">{tab.name}</span>
      <IconButton
        label={t("tabs.close", { name: tab.name })}
        className={`size-5 ${active ? "" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100"}`}
        onClick={(event) => {
          event.stopPropagation();
          closeTab(tab.id);
        }}
      >
        <X size={12} />
      </IconButton>
    </div>
  );
}

/** Top strip: dashboard button, one tab per open repository, settings. */
export function TabStrip() {
  const { t } = useTranslation();
  const { tabs, view, showHome, showSettings } = useTabs();

  return (
    <header className="flex h-9 shrink-0 items-stretch border-b border-subtle bg-surface">
      <div className="flex items-center border-r border-subtle px-1">
        <IconButton label={t("tabs.home")} pressed={view.kind === "home"} onClick={showHome}>
          <House size={15} />
        </IconButton>
      </div>
      <div role="tablist" aria-label={t("tabs.list")} className="flex min-w-0 items-stretch overflow-x-auto">
        {tabs.map((tab) => (
          <Tab key={tab.id} tab={tab} active={view.kind === "repo" && view.tabId === tab.id} />
        ))}
      </div>
      <div className="flex items-center px-1">
        <IconButton label={t("tabs.add")} onClick={showHome}>
          <Plus size={15} />
        </IconButton>
      </div>
      <div className="ml-auto flex items-center border-l border-subtle px-1">
        <IconButton label={t("tabs.settings")} pressed={view.kind === "settings"} onClick={showSettings}>
          <Settings size={15} />
        </IconButton>
      </div>
    </header>
  );
}
