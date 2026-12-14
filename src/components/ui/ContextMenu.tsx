import { type KeyboardEvent, useEffect, useRef } from "react";

import { PhaseBadge } from "./PhaseBadge";

export interface MenuItem {
  label: string;
  onSelect?: () => void;
  /** Phase that implements the action; the item is shown disabled until then. */
  phase?: number;
  separatorBefore?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}

/** A small menu at the pointer. Escape, a click elsewhere or scrolling closes it. */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const close = (event: Event) => {
      if (event.target instanceof Node && ref.current?.contains(event.target)) return;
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

  const onKeyDown = (event: KeyboardEvent) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (step !== 0 && buttons.length > 0) {
      event.preventDefault();
      buttons[(current + step + buttons.length) % buttons.length]?.focus();
    }
  };

  // Keep the menu inside the window.
  const left = Math.min(x, window.innerWidth - 260);
  const top = Math.min(y, window.innerHeight - items.length * 30 - 16);

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-50 min-w-56 rounded-md border border-subtle bg-raised py-1 shadow-xl"
      style={{ left, top }}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <div key={item.label}>
          {item.separatorBefore ? <div className="my-1 border-t border-subtle" /> : null}
          <button
            type="button"
            role="menuitem"
            disabled={!item.onSelect}
            className="flex h-7 w-full items-center gap-2 px-3 text-left hover:bg-surface focus:bg-surface focus:outline-none disabled:text-muted disabled:hover:bg-transparent"
            onClick={() => {
              onClose();
              item.onSelect?.();
            }}
          >
            <span className="flex-1">{item.label}</span>
            {item.phase !== undefined ? <PhaseBadge phase={item.phase} /> : null}
          </button>
        </div>
      ))}
    </div>
  );
}
