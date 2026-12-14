import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../components/ui/IconButton";
import { useNotifications } from "../stores/notifications";

/** Notifications stay until dismissed, so an error is never missed. */
export function Toasts() {
  const { t } = useTranslation();
  const { items, dismiss } = useNotifications();
  if (items.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-9 right-3 z-40 flex w-96 flex-col gap-2">
      {items.map((item) => (
        <div
          key={item.id}
          role={item.kind === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex items-start gap-2 rounded border bg-raised p-3 shadow-lg ${item.kind === "error" ? "border-danger" : "border-subtle"}`}
        >
          <div className="min-w-0 flex-1 select-text">
            <p className={item.kind === "error" ? "text-danger" : "text-fg"}>{item.text}</p>
            {item.detail ? <p className="mt-1 break-words font-mono text-xs text-muted">{item.detail}</p> : null}
          </div>
          <IconButton label={t("common.dismiss")} className="-mr-1 -mt-1" onClick={() => dismiss(item.id)}>
            <X size={14} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
