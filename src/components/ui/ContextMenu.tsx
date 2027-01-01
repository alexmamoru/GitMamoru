import { ChevronRight } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

export interface MenuItem {
  label: string;
  onSelect?: () => void;
  separatorBefore?: boolean;
  /** Items of a submenu, opened by hovering, clicking or Right. */
  children?: MenuItem[];
  /** Shown in the danger colour, e.g. delete. */
  danger?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}

const MENU_WIDTH = 260;
const ROW_HEIGHT = 30;

function buttons(container: HTMLElement | null): HTMLButtonElement[] {
  // Only the buttons of this level, not those of an open submenu.
  return [
    ...(container?.querySelectorAll<HTMLButtonElement>(
      ":scope > div > button:not(:disabled)",
    ) ?? []),
  ];
}

/**
 * Places a submenu right of its item, or left of it when the window ends
 * first; moved up when it would leave the bottom of the window.
 */
function Submenu({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: boolean; up: number }>({
    left: false,
    up: 0,
  });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const box = element.getBoundingClientRect();
    setPlace({
      left: box.right > window.innerWidth - 4,
      up: Math.max(0, box.bottom - (window.innerHeight - 4)),
    });
  }, []);
  return (
    <div
      ref={ref}
      className={`absolute top-0 z-10 -mt-1 ${place.left ? "right-full mr-0.5" : "left-full ml-0.5"}`}
      style={{
        transform: place.up ? `translateY(-${String(place.up)}px)` : undefined,
      }}
    >
      {children}
    </div>
  );
}

function MenuList({
  items,
  onClose,
  onBack,
  autoFocus,
}: {
  items: MenuItem[];
  onClose: () => void;
  /** Closes this submenu and returns to the parent (Left). */
  onBack?: () => void;
  autoFocus: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ index: number; focus: boolean } | null>(
    null,
  );

  useEffect(() => {
    if (autoFocus) buttons(ref.current)[0]?.focus();
  }, [autoFocus]);

  const onKeyDown = (event: KeyboardEvent) => {
    const list = buttons(ref.current);
    const current = list.indexOf(document.activeElement as HTMLButtonElement);
    if (current === -1) return; // The key belongs to an open submenu.
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const index = Number(list[current]?.dataset.index);
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowLeft" && onBack) {
      event.preventDefault();
      event.stopPropagation();
      onBack();
    } else if (event.key === "ArrowRight" && items[index]?.children) {
      event.preventDefault();
      event.stopPropagation();
      setOpen({ index, focus: true });
    } else if (step !== 0 && list.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      list[(current + step + list.length) % list.length]?.focus();
    }
  };

  return (
    <div
      ref={ref}
      role="menu"
      className="w-max min-w-56 max-w-[28rem] rounded-md border border-subtle bg-raised py-1 shadow-xl"
      onKeyDown={onKeyDown}
    >
      {items.map((item, index) => {
        const enabled = Boolean(item.onSelect ?? item.children);
        return (
          <div
            key={item.label}
            className="relative"
            onMouseEnter={() => {
              setOpen(item.children ? { index, focus: false } : null);
            }}
          >
            {item.separatorBefore ? (
              <div className="my-1 border-t border-subtle" />
            ) : null}
            <button
              type="button"
              role="menuitem"
              data-index={index}
              aria-haspopup={item.children ? "menu" : undefined}
              aria-expanded={item.children ? open?.index === index : undefined}
              disabled={!enabled}
              className={`flex h-7 w-full items-center gap-2 px-3 text-left hover:bg-surface focus:bg-surface focus:outline-none disabled:text-muted disabled:hover:bg-transparent ${item.danger ? "text-danger" : ""}`}
              onClick={() => {
                if (item.children) {
                  setOpen({ index, focus: true });
                  return;
                }
                onClose();
                item.onSelect?.();
              }}
            >
              <span className="flex-1 truncate whitespace-nowrap">
                {item.label}
              </span>
              {item.children ? (
                <ChevronRight size={13} className="text-muted" />
              ) : null}
            </button>
            {item.children && open?.index === index ? (
              <Submenu>
                <MenuList
                  items={item.children}
                  onClose={onClose}
                  autoFocus={open.focus}
                  onBack={() => {
                    setOpen(null);
                    buttons(ref.current)[index]?.focus();
                  }}
                />
              </Submenu>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** A small menu at the pointer. Escape, a click elsewhere or scrolling closes it. */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  // In the top layer, like the notices, which would cover it. Before the
  // first item takes the focus.
  useLayoutEffect(() => {
    const element = ref.current;
    if (typeof element?.showPopover === "function") element.showPopover();
  }, []);

  useEffect(() => {
    const close = (event: Event) => {
      if (event.target instanceof Node && ref.current?.contains(event.target))
        return;
      onClose();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("wheel", close, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("wheel", close, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  // Keep the menu inside the window; a submenu needs room on the right.
  const nested = items.some((item) => item.children);
  const left = Math.max(
    4,
    Math.min(x, window.innerWidth - MENU_WIDTH * (nested ? 2 : 1)),
  );
  const separators = items.filter((item) => item.separatorBefore).length;
  const top = Math.max(
    4,
    Math.min(
      y,
      window.innerHeight - items.length * ROW_HEIGHT - separators * 9 - 16,
    ),
  );

  return (
    <div
      ref={ref}
      data-menu
      popover="manual"
      className="fixed inset-auto z-50 m-0 overflow-visible border-0 bg-transparent p-0 text-inherit"
      style={{ left, top }}
    >
      <MenuList items={items} onClose={onClose} autoFocus />
    </div>
  );
}
