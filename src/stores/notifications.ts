import { create } from "zustand";

import { errorReason } from "../i18n/errorText";
import { useSettings } from "./settings";
import type { AppError } from "../types/generated/AppError";

/** Errors stay until dismissed; the other kinds disappear on their own. */
export type NotificationKind = "error" | "warning" | "success" | "info";

export interface Notification {
  id: number;
  kind: NotificationKind;
  text: string;
  detail: string | null;
}

interface NotificationsState {
  items: Notification[];
  push: (item: Omit<Notification, "id">) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

/**
 * How long notices other than errors stay (SET-10); errors stay until
 * dismissed so none is missed. Warnings stay half as long again.
 */
function lifetime(kind: Exclude<NotificationKind, "error">): number {
  const seconds = useSettings.getState().notifySeconds;
  return (kind === "warning" ? seconds * 1.5 : seconds) * 1000;
}
/** Oldest notices other than errors are dropped beyond this count. */
const MAX_INFO = 3;

export const useNotifications = create<NotificationsState>((set, get) => ({
  items: [],
  push: (item) => {
    const id = nextId++;
    set((state) => {
      const items = [...state.items, { ...item, id }];
      const info = items.filter((n) => n.kind !== "error");
      const dropped = new Set(
        info.slice(0, Math.max(0, info.length - MAX_INFO)).map((n) => n.id),
      );
      return { items: items.filter((n) => !dropped.has(n.id)) };
    });
    if (item.kind !== "error") {
      setTimeout(() => {
        get().dismiss(id);
      }, lifetime(item.kind));
    }
  },
  dismiss: (id) => {
    set((state) => ({ items: state.items.filter((item) => item.id !== id) }));
  },
}));

/** Neutral information, e.g. "no more matches". */
export function notifyInfo(text: string, detail: string | null = null) {
  useNotifications.getState().push({ kind: "info", text, detail });
}

/** An operation the user started has finished, e.g. "Pushed main". */
export function notifySuccess(text: string, detail: string | null = null) {
  // Success notices can be turned off; the result is visible anyway (SET-10).
  if (!useSettings.getState().notifySuccess) return;
  useNotifications.getState().push({ kind: "success", text, detail });
}

/** Something did not happen or needs attention, but nothing failed. */
export function notifyWarning(text: string, detail: string | null = null) {
  useNotifications.getState().push({ kind: "warning", text, detail });
}

/**
 * The one place where a failed operation is reported to the user (ARCH-P5).
 * `context` says what failed; the error code says why.
 */
export function reportError(error: AppError, context?: string) {
  const reason = errorReason(error);
  useNotifications.getState().push({
    kind: "error",
    text: context ? `${context} ${reason}` : reason,
    detail: error.detail,
  });
}
