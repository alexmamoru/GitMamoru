/**
 * New versions of the application (SET-11): the state of a check and of a
 * download. The messages themselves are kept with the settings.
 */
import { create } from "zustand";

import type { UpdateInfo } from "../types/generated/UpdateInfo";
import { MAX_UPDATE_MESSAGES, type UpdateMessage } from "./settingsModel";

export type Download =
  | { state: "running"; version: string; percent: number }
  | { state: "ready"; version: string; path: string }
  /** The system installs it, or asks for the password first. */
  | { state: "installing"; version: string; path: string }
  /** Installed; this process is still the former version. */
  | { state: "installed"; version: string };

interface UpdatesStore {
  checking: boolean;
  /** The running application's version, once known. */
  current: string | null;
  download: Download | null;
}

export const useUpdates = create<UpdatesStore>(() => ({
  checking: false,
  current: null,
  download: null,
}));

/** Whether version `a` is newer than `b`, number by number. */
export function isNewer(a: string, b: string): boolean {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

/**
 * The messages with `found` added first; `null` when that version was told
 * before, also when its message was deleted. A package that was still being
 * uploaded then is noticed.
 */
export function withUpdate(
  messages: UpdateMessage[],
  found: UpdateInfo,
  nowSeconds: number,
): { messages: UpdateMessage[]; isNew: boolean } | null {
  const known = messages.find((m) => m.version === found.version);
  if (known) {
    if (known.hasPackage === found.hasPackage) return null;
    return {
      messages: messages.map((m) =>
        m === known ? { ...m, hasPackage: found.hasPackage } : m,
      ),
      isNew: false,
    };
  }
  const published = Date.parse(found.publishedAt ?? "") / 1000;
  const message: UpdateMessage = {
    version: found.version,
    time: Number.isFinite(published) ? Math.floor(published) : nowSeconds,
    pageUrl: found.pageUrl,
    hasPackage: found.hasPackage,
    read: false,
    deleted: false,
  };
  return {
    messages: [message, ...messages].slice(0, MAX_UPDATE_MESSAGES),
    isNew: true,
  };
}
