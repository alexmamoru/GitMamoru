import { GitBranch, House, Plus, Settings, X } from "lucide-react";
import { type PointerEvent, useRef } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../components/ui/IconButton";
import { type RepoTab, useTabs } from "../stores/tabs";
import { beginDrag } from "../utils/drag";
import { closeTab } from "./repositoryActions";

/** Pixels the pointer moves before a press on a tab becomes a drag. */
const DRAG_THRESHOLD = 5;

/**
 * Dragging a tab moves it among the others: it changes places with a
 * neighbour once the pointer passes the middle of that neighbour.
 */
function useTabDrag(tabId: string) {
  const move = useTabs((state) => state.move);
  const dragged = useRef(false);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button"))
      return;
    const element = event.currentTarget;
    const list = element.parentElement;
    if (!list) return;
    const startX = event.clientX;
    dragged.current = false;
    let endSelection: (() => void) | null = null;

    const onMove = (e: globalThis.PointerEvent) => {
      if (!dragged.current) {
        if (Math.abs(e.clientX - startX) < DRAG_THRESHOLD) return;
        dragged.current = true;
        endSelection = beginDrag("grabbing");
        element.dataset.dragging = "true";
      }
      const others = [...list.querySelectorAll<HTMLElement>("[role=tab]")];
      const from = others.indexOf(element);
      // The first tab whose middle lies right of the pointer takes our place.
      let to = others.findIndex((tab) => {
        const box = tab.getBoundingClientRect();
        return e.clientX < box.left + box.width / 2;
      });
      if (to === -1) to = others.length - 1;
      else if (to > from) to -= 1;
      if (to !== from) move(tabId, to);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      delete element.dataset.dragging;
      endSelection?.();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return {
    onPointerDown,
    /** True right after a drag, so the click that ends it does nothing. */
    wasDragged: () => {
      const was = dragged.current;
      dragged.current = false;
      return was;
    },
  };
}

function Tab({ tab, active }: { tab: RepoTab; active: boolean }) {
  const { t } = useTranslation();
  const activate = useTabs((state) => state.activate);
  const drag = useTabDrag(tab.id);
  return (
    <div
      role="tab"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      title={tab.path}
      className={`group flex h-full max-w-72 shrink-0 cursor-default touch-none items-center gap-1.5 border-r border-subtle pl-3 pr-1 data-[dragging=true]:z-10 data-[dragging=true]:bg-raised data-[dragging=true]:shadow-lg ${active ? "bg-canvas text-fg" : "text-muted hover:bg-raised hover:text-fg"}`}
      onPointerDown={(event) => {
        // A tab is active as soon as it is pressed, also when it is dragged.
        if (event.button === 0) activate(tab.id);
        drag.onPointerDown(event);
      }}
      onClick={() => {
        if (!drag.wasDragged()) activate(tab.id);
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
        <IconButton
          label={t("tabs.home")}
          pressed={view.kind === "home"}
          onClick={showHome}
        >
          <House size={15} />
        </IconButton>
      </div>
      <div
        role="tablist"
        aria-label={t("tabs.list")}
        className="flex min-w-0 items-stretch overflow-x-auto"
      >
        {tabs.map((tab) => (
          <Tab
            key={tab.id}
            tab={tab}
            active={view.kind === "repo" && view.tabId === tab.id}
          />
        ))}
      </div>
      <div className="flex items-center px-1">
        <IconButton label={t("tabs.add")} onClick={showHome}>
          <Plus size={15} />
        </IconButton>
      </div>
      <div className="ml-auto flex items-center border-l border-subtle px-1">
        <IconButton
          label={t("tabs.settings")}
          pressed={view.kind === "settings"}
          onClick={showSettings}
        >
          <Settings size={15} />
        </IconButton>
      </div>
    </header>
  );
}
