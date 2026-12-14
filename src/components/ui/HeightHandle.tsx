import { type KeyboardEvent, type PointerEvent, useRef } from "react";

import { clamp } from "../../stores/settingsModel";
import { beginDrag } from "../../utils/drag";

interface HeightHandleProps {
  label: string;
  /** Height of the area below the handle. */
  height: number;
  limits: { min: number; max: number };
  defaultHeight: number;
  /** Called continuously while dragging. */
  onPreview: (height: number) => void;
  /** Called when the new height is final. */
  onCommit: (height: number) => void;
}

const KEY_STEP = 16;

/** Horizontal divider that resizes the area below it: dragging up makes it taller. */
export function HeightHandle({
  label,
  height,
  limits,
  defaultHeight,
  onPreview,
  onCommit,
}: HeightHandleProps) {
  const drag = useRef<{
    startY: number;
    start: number;
    current: number;
  } | null>(null);
  const endSelection = useRef<(() => void) | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    endSelection.current?.();
    endSelection.current = beginDrag("row-resize");
    drag.current = { startY: event.clientY, start: height, current: height };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    state.current = clamp(state.start - (event.clientY - state.startY), limits);
    onPreview(state.current);
  };
  const endDrag = () => {
    endSelection.current?.();
    endSelection.current = null;
    const state = drag.current;
    drag.current = null;
    if (state && state.current !== state.start) onCommit(state.current);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta =
      event.key === "ArrowUp"
        ? KEY_STEP
        : event.key === "ArrowDown"
          ? -KEY_STEP
          : 0;
    if (delta === 0) return;
    event.preventDefault();
    onCommit(clamp(height + delta, limits));
  };

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={height}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      tabIndex={0}
      title={label}
      className="group flex h-3 shrink-0 cursor-row-resize touch-none items-center justify-center outline-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => onCommit(defaultHeight)}
      onKeyDown={onKeyDown}
    >
      <div className="h-1 w-24 rounded bg-subtle transition-colors group-hover:bg-accent group-focus-visible:bg-accent" />
    </div>
  );
}
