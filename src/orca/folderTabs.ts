/** Which repositories of a folder are open in its tab; kept in the settings. */
import { create } from "zustand";

import type { OpenedRepository } from "../types/generated/OpenedRepository";
import type { RepositoryRecord } from "../types/generated/RepositoryRecord";
import { type Folder, type FolderRepository, request } from "./host";

interface Saved {
  open: string[];
  active: string | null;
}

/** The list of a folder's repositories, shown by FolderButton. */
export const useFolderList = create<{ shown: boolean }>(() => ({
  shown: false,
}));

const WEEK = 7 * 24 * 3600;
const AT_MOST = 10;

/** Worked in lately: ticked when nothing has been chosen yet. At least one. */
export function recentOnes(
  repositories: readonly FolderRepository[],
  nowSeconds: number,
): string[] {
  const recent = repositories.filter(
    ({ activity }) => nowSeconds - activity < WEEK,
  );
  return (
    recent.length ? recent.slice(0, AT_MOST) : repositories.slice(0, 1)
  ).map(({ path }) => path);
}

export function parseSaved(text: string | undefined): Saved {
  try {
    const { open, active } = JSON.parse(text ?? "{}") as Partial<Saved>;
    if (Array.isArray(open)) return { open, active: active ?? null };
  } catch {
    // Chosen anew.
  }
  return { open: [], active: null };
}

export const known = async () =>
  (await request("repos_list", {})) as RepositoryRecord[];

/** The record of a repository; one the application has not seen yet is added. */
export async function recordOf(
  path: string,
  records: readonly RepositoryRecord[],
): Promise<RepositoryRecord> {
  return (
    records.find((record) => record.path === path) ??
    ((await request("repo_open", { path })) as OpenedRepository).record
  );
}

/** The tabs chosen before; the list when there are none. */
export async function loadFolderTabs({ key }: Folder) {
  const settings = (await request("settings_load", {})) as Record<
    string,
    string | undefined
  >;
  const { open, active } = parseSaved(settings[key]);
  const records = open.length ? await known() : [];
  const tabs = await Promise.all(
    open.map((path) =>
      recordOf(path, records).then(
        (repository) => ({ repository, active: path === active }),
        // Removed meanwhile.
        () => null,
      ),
    ),
  );
  const found = tabs.filter((tab) => tab !== null);
  if (!found.length) useFolderList.setState({ shown: true });
  return found;
}

export async function saveFolderTabs(
  { key }: Folder,
  ids: readonly number[],
  active: number | null,
) {
  const paths = new Map((await known()).map(({ id, path }) => [id, path]));
  const saved: Saved = {
    open: ids.flatMap((id) => paths.get(id) ?? []),
    active: active === null ? null : (paths.get(active) ?? null),
  };
  await request("settings_set", { key, value: JSON.stringify(saved) });
}
