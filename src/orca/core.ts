/** Stands in for `@tauri-apps/api/core` in an Orca tab (see host.ts). */
import type { OpenedRepository } from "../types/generated/OpenedRepository";
import { openedRepository, request } from "./host";

/**
 * What the tab does itself: it shows the repository of its workspace, leaves
 * the saved tabs to the window of the application, and the application's
 * updates too.
 */
const own: Record<
  string,
  ((args: Record<string, unknown>) => unknown) | undefined
> = {
  settings_load: async () => ({
    ...((await request("settings_load", {})) as Record<string, string>),
    "tabs.remember": "true",
  }),
  tabs_load: async () => {
    const path = openedRepository();
    if (!path) return [];
    const { record } = (await request("repo_open", {
      path,
    })) as OpenedRepository;
    return [{ repository: record, active: true }];
  },
  tabs_save: () => null,
  update_check: () => null,
  window_zoom: ({ scale }) => {
    document.documentElement.style.zoom = String(scale);
    return null;
  },
  // The worker has no display; Orca opens the page, and asks first when needed.
  open_url: async ({ url }) => {
    await window.orca.shell?.openExternal(String(url));
    return null;
  },
};

export async function invoke<T>(
  cmd: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const handler = own[cmd];
  return (await (handler ? handler(args) : request(cmd, args))) as T;
}
