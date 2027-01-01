/** Stands in for `@tauri-apps/api/core` in an Orca tab (see host.ts). */
import { known, loadFolderTabs, recordOf, saveFolderTabs } from "./folderTabs";
import { opened, request } from "./host";

/**
 * What the tab does itself: it shows the repository of its workspace, or those
 * chosen in its folder, and leaves the saved tabs and the updates to the window
 * of the application.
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
    const { repository: path, folder } = await opened();
    if (folder) return loadFolderTabs(folder);
    if (!path) return [];
    // The repository itself is read when its tab shows it.
    const repository = await recordOf(path, await known());
    return [{ repository, active: true }];
  },
  tabs_save: async ({ ids, active }) => {
    const { folder } = await opened();
    if (folder)
      await saveFolderTabs(folder, ids as number[], active as number | null);
    return null;
  },
  update_check: () => null,
  menu_set: () => null,
  window_theme: () => null,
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
