import { type KeyboardEvent, type PointerEvent, useRef } from "react";

import { clamp } from "../../stores/settingsModel";
import { beginDrag } from "../../utils/drag";

interface SplitHandleProps {
  /** Which panel the handle resizes; decides the drag direction. */
  side: "left" | "right";
  label: string;
  width: number;
  limits: { min: number; max: number };
  defaultWidth: number;
  /** Called continuously while dragging. */
  onPreview: (width: number) => void;
  /** Called when the new width is final. */
  onCommit: (width: number) => void;
}

const KEY_STEP = 16;

/** Vertical divider that resizes the panel next to it by pointer or keyboard. */
export function SplitHandle({
  side,
  label,
  width,
  limits,
  defaultWidth,
  onPreview,
  onCommit,
}: SplitHandleProps) {
  const drag = useRef<{
    startX: number;
    startWidth: number;
    current: number;
  } | null>(null);
  const endSelection = useRef<(() => void) | null>(null);
  const direction = side === "left" ? 1 : -1;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    endSelection.current?.();
    endSelection.current = beginDrag("col-resize");
    drag.current = { startX: event.clientX, startWidth: width, current: width };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    state.current = clamp(
      state.startWidth + (event.clientX - state.startX) * direction,
      limits,
    );
    onPreview(state.current);
  };
  const endDrag = () => {
    endSelection.current?.();
    endSelection.current = null;
    const state = drag.current;
    drag.current = null;
    if (state && state.current !== state.startWidth) onCommit(state.current);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta =
      event.key === "ArrowRight"
        ? KEY_STEP
        : event.key === "ArrowLeft"
          ? -KEY_STEP
          : 0;
    if (delta === 0) return;
    event.preventDefault();
    onCommit(clamp(width + delta * direction, limits));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      tabIndex={0}
      title={label}
      className="group relative z-10 -mx-1 w-2 shrink-0 cursor-col-resize touch-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => onCommit(defaultWidth)}
      onKeyDown={onKeyDown}
    >
      <div className="mx-auto h-full w-px bg-subtle transition-colors group-hover:w-0.5 group-hover:bg-accent group-focus-visible:bg-accent" />
    </div>
  );
}
