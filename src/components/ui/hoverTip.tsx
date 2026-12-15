import { type MouseEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** How long the pointer rests on an element before its tip shows. */
const TIP_DELAY_MS = 450;

/**
 * A tip in the application's style (not the system tooltip): to the right of
 * the element, or of the open list it is in, so it never covers that list.
 * Spread `show` and `hide` on the element's mouse enter and leave, and render
 * `tip`.
 */
export function useHoverTip(text: string | null) {
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  const show = (event: MouseEvent) => {
    if (!text) return;
    const element = event.currentTarget as HTMLElement;
    clear();
    timer.current = setTimeout(() => {
      const box = element.getBoundingClientRect();
      const list = element.closest('[role="list"]')?.getBoundingClientRect();
      setPosition({
        left: Math.max(box.right, list?.right ?? 0) + 8,
        top: box.top + box.height / 2,
      });
    }, TIP_DELAY_MS);
  };
  const hide = () => {
    clear();
    setPosition(null);
  };
  const tip =
    position && text
      ? createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-[60] -translate-y-1/2 whitespace-pre rounded border border-subtle bg-raised px-2 py-1 font-mono text-[11px] leading-snug text-fg shadow-xl"
            style={{ left: position.left, top: position.top }}
          >
            {text}
          </div>,
          document.body,
        )
      : null;
  return { show, hide, tip };
}
