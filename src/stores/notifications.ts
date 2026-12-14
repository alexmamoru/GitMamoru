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

export const useNotifications = create<NotificationsState>((set) => ({
  items: [],
  push: (item) => set((state) => ({ items: [...state.items, { ...item, id: nextId++ }] })),
  dismiss: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) })),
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
