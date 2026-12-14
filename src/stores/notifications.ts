import { create } from "zustand";

import i18n from "../i18n";
import type { AppError } from "../types/generated/AppError";

export interface Notification {
  id: number;
  kind: "error" | "info";
  text: string;
  detail: string | null;
}

interface NotificationsState {
  items: Notification[];
  push: (item: Omit<Notification, "id">) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

/** Information disappears on its own; errors stay until dismissed so none is missed. */
const INFO_LIFETIME_MS = 6000;
/** Oldest information notices are dropped beyond this count. */
const MAX_INFO = 3;

export const useNotifications = create<NotificationsState>((set, get) => ({
  items: [],
  push: (item) => {
    const id = nextId++;
    set((state) => {
      const items = [...state.items, { ...item, id }];
      const info = items.filter((n) => n.kind === "info");
      const dropped = new Set(info.slice(0, Math.max(0, info.length - MAX_INFO)).map((n) => n.id));
      return { items: items.filter((n) => !dropped.has(n.id)) };
    });
    if (item.kind === "info") {
      setTimeout(() => {
        get().dismiss(id);
      }, INFO_LIFETIME_MS);
    }
  },
  dismiss: (id) => {
    set((state) => ({ items: state.items.filter((item) => item.id !== id) }));
  },
}));

export function notifyInfo(text: string, detail: string | null = null) {
  useNotifications.getState().push({ kind: "info", text, detail });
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
