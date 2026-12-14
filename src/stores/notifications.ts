import { create } from "zustand";

import i18n from "../i18n";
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

/** How long notices other than errors stay; errors stay until dismissed so none is missed. */
const LIFETIME_MS: Record<Exclude<NotificationKind, "error">, number> = {
  success: 4000,
  info: 6000,
  warning: 9000,
};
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
      }, LIFETIME_MS[item.kind]);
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
  const reason = i18n.t(`errors.${error.code}`);
  useNotifications.getState().push({
    kind: "error",
    text: context ? `${context} ${reason}` : reason,
    detail: error.detail,
  });
}
