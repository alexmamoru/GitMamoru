import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../components/ui/IconButton";
import {
  type NotificationKind,
  useNotifications,
} from "../stores/notifications";

/** Colour and icon of each kind: red error, green success, orange warning. */
const STYLE: Record<
  NotificationKind,
  { Icon: typeof Info; accent: string; border: string; tint: string }
> = {
  error: {
    Icon: CircleAlert,
    accent: "text-danger",
    border: "border-l-danger",
    tint: "bg-danger/10",
  },
  success: {
    Icon: CircleCheck,
    accent: "text-success",
    border: "border-l-success",
    tint: "bg-success/10",
  },
  warning: {
    Icon: TriangleAlert,
    accent: "text-caution",
    border: "border-l-caution",
    tint: "bg-caution/10",
  },
  info: {
    Icon: Info,
    accent: "text-accent",
    border: "border-l-accent",
    tint: "bg-accent/10",
  },
};

/**
 * Notices in the bottom-left corner, above the status bar. Errors stay until
 * dismissed so none is missed; the other kinds go away on their own.
 */
export function Toasts() {
  const { t } = useTranslation();
  const { items, dismiss } = useNotifications();
  const ref = useRef<HTMLDivElement>(null);
  // In the top layer, raised again for each new notice, so a notice shows
  // above an open dialog (a dialog is in the top layer too).
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof element.showPopover !== "function") return;
    if (element.matches(":popover-open")) element.hidePopover();
    element.showPopover();
  }, [items.length]);
  if (items.length === 0) return null;

  return (
    <div
      ref={ref}
      data-toasts
      popover="manual"
      className="pointer-events-none fixed inset-auto bottom-9 left-3 z-40 m-0 flex w-96 max-w-[calc(100vw-1.5rem)] flex-col-reverse gap-2 overflow-visible border-0 bg-transparent p-0"
    >
      {[...items].reverse().map((item) => {
        const { Icon, accent, border, tint } = STYLE[item.kind];
        return (
          <div
            key={item.id}
            role={item.kind === "error" ? "alert" : "status"}
            className={`pointer-events-auto overflow-hidden rounded-md border border-l-4 border-subtle bg-raised shadow-lg ${border}`}
          >
            <div className={`flex items-start gap-2.5 px-3 py-2.5 ${tint}`}>
              <Icon
                size={18}
                className={`mt-px shrink-0 ${accent}`}
                aria-hidden
              />
              <div className="min-w-0 flex-1 select-text">
                <p className="text-fg">{item.text}</p>
                {item.detail ? (
                  <p className="mt-1 max-h-32 overflow-y-auto break-words font-mono text-xs text-muted">
                    {item.detail}
                  </p>
                ) : null}
              </div>
              <IconButton
                label={t("common.dismiss")}
                className="-mr-1 -mt-0.5 size-6"
                onClick={() => dismiss(item.id)}
              >
                <X size={14} />
              </IconButton>
            </div>
          </div>
        );
      })}
    </div>
  );
}
