/**
 * In a workspace that is a folder of repositories: a button beside the tabs
 * with the list of them, where the user ticks those to have open.
 */
import { FolderGit2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  attentionReasons,
  closeTab,
  requestCloseTab,
} from "../app/repositoryActions";
import { tabStripExtra } from "../app/tabStripExtra";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { IconButton } from "../components/ui/IconButton";
import { ipc, toAppError } from "../services/ipc";
import { reportError } from "../stores/notifications";
import { useRepositories } from "../stores/repositories";
import { useTabs } from "../stores/tabs";
import type { RepositorySummary } from "../types/generated/RepositorySummary";
import { headLabel } from "../utils/git";
import { formatRelative } from "../utils/time";
import { recentOnes, recordOf, useFolderList } from "./folderTabs";
import { type Folder, opened } from "./host";

/** Repositories whose state is read at the same time. */
const AT_ONCE = 4;
const now = () => Math.floor(Date.now() / 1000);

/** Opens the chosen ones as tabs and closes those of the folder left out. */
async function apply(folder: Folder, chosen: ReadonlySet<string>) {
  const wasEmpty = useTabs.getState().tabs.length === 0;
  const records = await ipc.reposList();
  for (const { path } of folder.repositories) {
    const tab = useTabs.getState().tabs.find((each) => each.path === path);
    if (chosen.has(path) && !tab) {
      const record = await recordOf(path, records);
      useRepositories.getState().remember(record);
      // Read when it is first shown, as tabs of the last session are.
      useTabs
        .getState()
        .open(
          { repoId: record.id, path: record.path, name: record.name },
          false,
        );
    } else if (!chosen.has(path) && tab) {
      if (attentionReasons(path).length) requestCloseTab(tab.id);
      else closeTab(tab.id);
    }
  }
  const { tabs, activate } = useTabs.getState();
  if (wasEmpty && tabs[0]) activate(tabs[0].id);
}

function FolderList({ folder, close }: { folder: Folder; close: () => void }) {
  const { t, i18n } = useTranslation();
  const { repositories } = folder;
  const [isFirst] = useState(() => useTabs.getState().tabs.length === 0);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        isFirst
          ? recentOnes(repositories, now())
          : useTabs.getState().tabs.map(({ path }) => path),
      ),
  );
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [summaries, setSummaries] = useState<
    Partial<Record<string, RepositorySummary>>
  >({});
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let closed = false;
    const waiting = repositories.map(({ path }) => path);
    const read = async () => {
      for (;;) {
        const path = waiting.shift();
        if (path === undefined || closed) return;
        const summary = await ipc.repoSummary(path, true).catch(() => null);
        // Unmounted while Git was running.
        if (summary) setSummaries((all) => ({ ...all, [path]: summary }));
      }
    };
    for (let index = 0; index < AT_ONCE; index += 1) void read();
    return () => {
      closed = true;
    };
  }, [repositories]);

  /** With uncommitted changes, and not yet decided on by the user. */
  const ticked = useMemo(() => {
    const all = new Set(chosen);
    if (isFirst)
      for (const { path } of repositories)
        if (!touched.has(path) && summaries[path]?.changes?.total)
          all.add(path);
    return all;
  }, [chosen, isFirst, repositories, summaries, touched]);

  const wanted = filter.trim().toLowerCase();
  const visible = repositories.filter(({ rel }) =>
    rel.toLowerCase().includes(wanted),
  );
  const tick = (paths: string[], on: boolean) => {
    const next = new Set(ticked);
    for (const path of paths)
      if (on) next.add(path);
      else next.delete(path);
    setChosen(next);
    setTouched(new Set([...touched, ...paths]));
  };
  const visibleTicked = visible.filter(({ path }) => ticked.has(path)).length;
  const count = repositories.filter(({ path }) => ticked.has(path)).length;

  const submit = () => {
    if (!count || busy) return;
    setBusy(true);
    apply(folder, ticked)
      .catch((error: unknown) => reportError(toAppError(error)))
      .finally(close);
  };

  return (
    <Dialog
      open
      wide
      title={t("orca.choose", { name: folder.name })}
      onClose={close}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={!count || busy}>
            {t("orca.open", { count })}
          </Button>
        </>
      }
    >
      <p className="text-muted">{t("orca.hint")}</p>
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 pl-2">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={visible.length > 0 && visibleTicked === visible.length}
            ref={(box) => {
              if (box)
                box.indeterminate =
                  visibleTicked > 0 && visibleTicked < visible.length;
            }}
            onChange={(event) =>
              tick(
                visible.map(({ path }) => path),
                event.target.checked,
              )
            }
          />
          {t("orca.all")}
        </label>
        <input
          type="search"
          aria-label={t("orca.filter")}
          placeholder={t("orca.filter")}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="ml-auto h-8 w-64 rounded border border-subtle bg-canvas px-2"
        />
      </div>
      <fieldset className="min-w-0">
        <legend className="sr-only">{t("orca.repositories")}</legend>
        <ul className="max-h-[50vh] overflow-y-auto rounded border border-subtle">
          {visible.map(({ path, rel, activity }) => {
            const summary = summaries[path];
            const changes = summary?.changes?.total ?? 0;
            return (
              <li
                key={path}
                className="border-b border-b-subtle last:border-b-0"
              >
                <label className="flex cursor-pointer items-center gap-2 px-2 py-1.5 hover:bg-raised">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-accent"
                    checked={ticked.has(path)}
                    onChange={(event) => tick([path], event.target.checked)}
                  />
                  <span className="min-w-0 flex-1 truncate" title={path}>
                    {rel}
                  </span>
                  <span className="w-40 shrink-0 truncate text-muted">
                    {summary ? headLabel(summary.head, t) : ""}
                  </span>
                  <span className="w-32 shrink-0 truncate text-caution">
                    {changes ? t("dashboard.changes", { count: changes }) : ""}
                  </span>
                  <span className="w-32 shrink-0 truncate text-right text-muted">
                    {activity
                      ? formatRelative(activity, now(), i18n.language)
                      : ""}
                  </span>
                </label>
              </li>
            );
          })}
          {visible.length ? null : (
            <li className="p-3 text-muted">{t("orca.empty")}</li>
          )}
        </ul>
      </fieldset>
    </Dialog>
  );
}

function FolderButton() {
  const { t } = useTranslation();
  const shown = useFolderList((state) => state.shown);
  const [folder, setFolder] = useState<Folder | null>(null);
  useEffect(() => {
    opened().then(
      (found) => setFolder(found.folder ?? null),
      // Shown by the first command of the application.
      () => undefined,
    );
  }, []);
  if (!folder) return null;
  const show = (now: boolean) => useFolderList.setState({ shown: now });
  return (
    <>
      <IconButton label={t("orca.repositories")} onClick={() => show(true)}>
        <FolderGit2 size={15} />
      </IconButton>
      {shown ? <FolderList folder={folder} close={() => show(false)} /> : null}
    </>
  );
}

tabStripExtra.render = () => <FolderButton />;
