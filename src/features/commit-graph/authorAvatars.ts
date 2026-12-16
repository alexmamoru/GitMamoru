/**
 * Commit authors' pictures from GitLab, as the reference shows them: when the
 * repository is linked to a connected GitLab account, the instance is asked
 * for the picture of each author's e-mail (the user's avatar, or the
 * instance's default). Until one is loaded, or without one, the identicon
 * stays. The backend fetches the images and returns `data:` URLs.
 */
import { useSyncExternalStore } from "react";

import { ipc } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";

type Entry =
  | { state: "loading" }
  | { state: "none"; until: number }
  | { state: "ready"; url: string; image: HTMLImageElement };

/** After a failure (offline, say) the address is tried again later. */
const RETRY_MS = 5 * 60_000;
/** Requests at a time, so a long history does not flood the instance. */
const PARALLEL = 4;

const entries = new Map<string, Entry>();
const queue: (() => Promise<void>)[] = [];
let running = 0;
let version = 0;
const listeners = new Set<() => void>();

function changed() {
  version++;
  for (const listener of listeners) listener();
}

function pump() {
  while (running < PARALLEL && queue.length > 0) {
    const task = queue.shift();
    if (!task) break;
    running++;
    void task().finally(() => {
      running--;
      pump();
    });
  }
}

function keyOf(account: number, email: string): string {
  return `${String(account)}\n${email.trim().toLowerCase()}`;
}

function request(account: number, email: string, key: string) {
  entries.set(key, { state: "loading" });
  queue.push(async () => {
    try {
      const url = await ipc.hostingAuthorAvatar(account, email);
      if (!url) {
        entries.set(key, { state: "none", until: Infinity });
        return;
      }
      const image = new Image();
      image.src = url;
      await image.decode();
      entries.set(key, { state: "ready", url, image });
      changed();
    } catch {
      entries.set(key, { state: "none", until: Date.now() + RETRY_MS });
    }
  });
  pump();
}

/** The loaded entry for an author, asking for it when not yet known. */
function lookup(account: number | null, email: string): Entry | undefined {
  if (account === null || !email.includes("@")) return undefined;
  const key = keyOf(account, email);
  const entry = entries.get(key);
  if (!entry || (entry.state === "none" && Date.now() > entry.until))
    request(account, email, key);
  return entries.get(key);
}

/** The picture to draw on the graph, or null for the identicon. */
export function authorImage(
  account: number | null,
  email: string,
): HTMLImageElement | null {
  const entry = lookup(account, email);
  return entry?.state === "ready" ? entry.image : null;
}

/** Changes whenever a picture arrives, so the graph can be drawn again. */
export function useAuthorAvatarsVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => version,
  );
}

/** The GitLab account linked to a repository, if any. */
export function useAvatarAccount(path: string): number | null {
  return useHosting((state) => state.repos[path]?.link?.accountId ?? null);
}

/** A `data:` URL of an author's picture for an `<img>`, or null. */
export function useAuthorAvatar(path: string, email: string): string | null {
  const account = useAvatarAccount(path);
  useAuthorAvatarsVersion();
  const entry = lookup(account, email);
  return entry?.state === "ready" ? entry.url : null;
}
