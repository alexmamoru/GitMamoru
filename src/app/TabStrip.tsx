import {
  ChevronLeft,
  ChevronRight,
  GitBranch,
  House,
  Plus,
  Settings,
  X,
} from "lucide-react";
import {
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../components/ui/IconButton";
import { useSettings } from "../stores/settings";
import { type RepoTab, useTabs } from "../stores/tabs";
import { beginDrag } from "../utils/drag";
import { NotificationCenter } from "./NotificationCenter";
import { ProfileMenu } from "./ProfileMenu";
import { requestCloseTab } from "./repositoryActions";
import { tabStripExtra } from "./tabStripExtra";

/** Pixels the pointer moves before a press on a tab becomes a drag. */
const DRAG_THRESHOLD = 5;

/**
 * Dragging a tab: the tab follows the pointer, lifted above the others, and
 * changes places with another once the pointer passes that one's middle, on
 * any line when the tabs are wrapped. The new order is saved with the session.
 */
function useTabDrag(tabId: string) {
  const move = useTabs((state) => state.move);
  const dragged = useRef(false);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button"))
      return;
    // No text selection and no native drag from a press on a tab.
    event.preventDefault();
    const element = event.currentTarget;
    const list = element.parentElement;
    if (!list) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const start = element.getBoundingClientRect();
    const grab = { x: startX - start.left, y: startY - start.top };
    const shift = { x: 0, y: 0 };
    const pointer = { x: startX, y: startY };
    let frame: number | null = null;
    dragged.current = false;
    let endSelection: (() => void) | null = null;

    // Places the tab under the pointer, from where the layout puts it now.
    const follow = () => {
      frame = null;
      const now = element.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      const within = (value: number, from: number, to: number) =>
        Math.max(from, Math.min(value, to));
      const left = within(
        pointer.x - grab.x,
        box.left,
        box.right - now.width,
      );
      const top = within(
        pointer.y - grab.y,
        box.top,
        box.bottom - now.height,
      );
      shift.x += left - now.left;
      shift.y += top - now.top;
      element.style.transform = `translate(${String(shift.x)}px, ${String(shift.y)}px)`;
    };

    const onMove = (e: globalThis.PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      if (!dragged.current) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD)
          return;
        dragged.current = true;
        endSelection = beginDrag("grabbing");
        element.dataset.dragging = "true";
      }
      const tabs = [...list.querySelectorAll<HTMLElement>("[role=tab]")];
      const from = tabs.indexOf(element);
      const lines = list.getBoundingClientRect();
      const y = Math.max(lines.top, Math.min(e.clientY, lines.bottom - 1));
      // The first other tab on a line below, or whose middle lies right of the
      // pointer on its line, takes our place.
      let to = tabs.findIndex((tab) => {
        if (tab === element) return false;
        const box = tab.getBoundingClientRect();
        return (
          y < box.top || (y < box.bottom && e.clientX < box.left + box.width / 2)
        );
      });
      if (to === -1) to = tabs.length - 1;
      else if (to > from) to -= 1;
      if (to !== from) move(tabId, to);
      // After a move React re-orders the tabs; follow once the layout is updated.
      if (frame === null) frame = requestAnimationFrame(follow);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (frame !== null) cancelAnimationFrame(frame);
      element.style.transform = "";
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

function Tab({
  tab,
  active,
  wrap,
}: {
  tab: RepoTab;
  active: boolean;
  wrap: boolean;
}) {
  const { t } = useTranslation();
  const activate = useTabs((state) => state.activate);
  const drag = useTabDrag(tab.id);
  const element = useRef<HTMLDivElement>(null);
  // Opened from elsewhere or with the keyboard, it may be out of sight.
  useEffect(() => {
    if (active)
      element.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <div
      ref={element}
      role="tab"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      title={tab.path}
      className={`group relative flex ${wrap ? "h-9 border-b border-b-subtle" : "h-full"} max-w-72 shrink-0 cursor-pointer touch-none select-none items-center gap-1.5 border-r border-t-2 border-r-subtle pl-3 pr-1 data-[dragging=true]:z-20 data-[dragging=true]:cursor-grabbing data-[dragging=true]:rounded-t data-[dragging=true]:border-t-accent data-[dragging=true]:bg-raised data-[dragging=true]:text-fg data-[dragging=true]:opacity-95 data-[dragging=true]:shadow-[0_6px_18px_rgba(0,0,0,0.55)] ${active ? "border-t-accent bg-canvas text-fg" : "border-t-transparent text-muted hover:bg-raised hover:text-fg"}`}
      onPointerDown={(event) => {
        // A tab is active as soon as it is pressed, also when it is dragged.
        if (event.button === 0) activate(tab.id);
        drag.onPointerDown(event);
      }}
      onClick={() => {
        if (!drag.wasDragged()) activate(tab.id);
      }}
      onAuxClick={(event) => {
        if (event.button === 1) requestCloseTab(tab.id);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") activate(tab.id);
      }}
    >
      <GitBranch size={13} className="shrink-0" />
      <span className="truncate">{tab.name}</span>
      <IconButton
        label={t("tabs.close", { name: tab.name })}
        className="size-5 shrink-0 opacity-70 hover:opacity-100"
        onClick={(event) => {
          event.stopPropagation();
          requestCloseTab(tab.id);
        }}
      >
        <X size={12} />
      </IconButton>
    </div>
  );
}

interface Overflow {
  left: boolean;
  right: boolean;
}

/** On which sides a row that scrolls sideways has more than is in sight. */
function overflowOf(element: HTMLElement): Overflow {
  const { scrollLeft, clientWidth, scrollWidth } = element;
  // A pixel of rounding is not a hidden tab.
  return {
    left: scrollLeft > 1,
    right: scrollLeft + clientWidth < scrollWidth - 1,
  };
}

const sameOverflow = (next: Overflow) => (now: Overflow) =>
  now.left === next.left && now.right === next.right ? now : next;

/** Top strip: dashboard button, one tab per open repository, settings, profile. */
export function TabStrip() {
  const { t } = useTranslation();
  const { tabs, view, showHome, showSettings } = useTabs();
  const wrap = useSettings((state) => state.wrapTabs);
  const list = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });
  const more = wrap ? { left: false, right: false } : overflow;
  // Told at once and whenever the width changes; again when the tabs do.
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setOverflow(sameOverflow(overflowOf(element)));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [tabs, wrap]);

  // The arrows take room: the active tab may have gone under the shade.
  const scrolls = more.left || more.right;
  useEffect(() => {
    if (scrolls)
      list.current
        ?.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [scrolls]);

  /** Shown on both sides while the tabs do not fit; the idle one is dimmed. */
  const arrow = (direction: 1 | -1) =>
    scrolls ? (
      <button
        type="button"
        tabIndex={-1}
        aria-label={t(direction === 1 ? "tabs.scrollRight" : "tabs.scrollLeft")}
        title={t(direction === 1 ? "tabs.scrollRight" : "tabs.scrollLeft")}
        disabled={direction === 1 ? !more.right : !more.left}
        className="flex w-6 shrink-0 items-center justify-center text-fg hover:bg-raised disabled:text-muted/40 disabled:hover:bg-transparent"
        onClick={() => {
          const element = list.current;
          element?.scrollBy({
            left: direction * element.clientWidth * 0.75,
            behavior: "smooth",
          });
        }}
      >
        {direction === 1 ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
      </button>
    ) : null;

  return (
    <header
      className={`flex shrink-0 items-stretch border-b border-subtle bg-surface ${wrap ? "min-h-9" : "h-9"}`}
    >
      <div className="flex h-9 items-center border-r border-subtle px-1">
        <IconButton
          label={t("tabs.home")}
          pressed={view.kind === "home"}
          onClick={showHome}
        >
          <House size={15} />
        </IconButton>
      </div>
      {arrow(-1)}
      <div className="relative flex min-w-0">
        <div
          ref={list}
          role="tablist"
          aria-label={t("tabs.list")}
          // No scroll bar: it lies over the tabs and takes the clicks meant for
          // them. The arrows and the wheel scroll, and the active tab comes into
          // sight. Wrapped, there are at most six lines; more scroll.
          className={`no-scrollbar flex min-w-0 ${wrap ? "-mb-px max-h-54 flex-wrap overflow-y-auto" : "scroll-px-8 items-stretch overflow-x-auto"}`}
          onScroll={(event) => {
            setOverflow(sameOverflow(overflowOf(event.currentTarget)));
          }}
          onWheel={(event) => {
            if (!wrap && event.deltaX === 0)
              event.currentTarget.scrollLeft += event.deltaY;
          }}
        >
          {tabs.map((tab) => (
            <Tab
              key={tab.id}
              tab={tab}
              wrap={wrap}
              active={view.kind === "repo" && view.tabId === tab.id}
            />
          ))}
        </div>
        {/* Tabs go on under the shade; it takes no clicks. */}
        {more.left ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-linear-to-r from-surface to-transparent"
          />
        ) : null}
        {more.right ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-linear-to-l from-surface to-transparent"
          />
        ) : null}
      </div>
      {arrow(1)}
      <div className="flex h-9 items-center px-1">
        <IconButton label={t("tabs.add")} onClick={showHome}>
          <Plus size={15} />
        </IconButton>
        {tabStripExtra.render?.()}
      </div>
      <div className="ml-auto flex h-9 items-center gap-0.5 border-l border-subtle px-1">
        <NotificationCenter />
        <IconButton
          label={t("tabs.settings")}
          pressed={view.kind === "settings"}
          onClick={showSettings}
        >
          <Settings size={15} />
        </IconButton>
        <ProfileMenu />
      </div>
    </header>
  );
}
