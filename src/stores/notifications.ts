import { create } from "zustand";

import { errorReason } from "../i18n/errorText";
import { useSettings } from "./settings";
import type { AppError } from "../types/generated/AppError";

/** Errors and new versions stay until dismissed; the other kinds disappear on their own. */
export type NotificationKind = "error" | "warning" | "success" | "info";

export interface Notification {
  id: number;
  kind: NotificationKind;
  text: string;
  detail: string | null;
  /**
   * The version of the application it tells about (SET-11): it has the
   * download and the release page, and stays until the user closes it.
   */
  update?: string;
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

const stays = (item: Omit<Notification, "id">) =>
  item.kind === "error" || item.update !== undefined;

export const useNotifications = create<NotificationsState>((set, get) => ({
  items: [],
  push: (item) => {
    const id = nextId++;
    set((state) => {
      const items = [...state.items, { ...item, id }];
      const info = items.filter((n) => !stays(n));
      const dropped = new Set(
        info.slice(0, Math.max(0, info.length - MAX_INFO)).map((n) => n.id),
      );
      return { items: items.filter((n) => !dropped.has(n.id)) };
    });
    if (item.kind !== "error" && !stays(item)) {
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

/** A new version, once at a time; closing it counts as having read it. */
export function notifyUpdate(version: string, text: string) {
  const { items, push, dismiss } = useNotifications.getState();
  if (items.some((n) => n.update === version)) return;
  for (const older of items.filter((n) => n.update)) dismiss(older.id);
  push({ kind: "info", text, detail: null, update: version });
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
