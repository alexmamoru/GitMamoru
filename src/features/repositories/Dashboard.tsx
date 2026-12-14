import { Download, FolderGit2, FolderOpen, FolderPlus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { loadDevFixtures } from "../../app/commands";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { DevBadge, PhaseBadge } from "../../components/ui/PhaseBadge";
import { useRepositories } from "../../stores/repositories";
import { type RepositoryEntry, useTabs } from "../../stores/tabs";

/** Open / clone / create. They need the Git backend, which arrives in Phase 2. */
function RepositoryActions() {
  const { t } = useTranslation();
  const actions = [
    { key: "open", icon: <FolderOpen size={14} /> },
    { key: "clone", icon: <Download size={14} /> },
    { key: "init", icon: <FolderPlus size={14} /> },
  ];
  return (
    <>
      {actions.map(({ key, icon }) => (
        <Button key={key} disabled className="border border-subtle">
          {icon}
          {t(`dashboard.${key}`)}
          <PhaseBadge phase={2} />
        </Button>
      ))}
    </>
  );
}

function RepositoryRow({ entry }: { entry: RepositoryEntry }) {
  const { t } = useTranslation();
  const open = useTabs((state) => state.open);
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-center gap-3 rounded px-3 py-2 text-left hover:bg-raised"
        onClick={() => open(entry)}
      >
        <FolderGit2 size={18} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-medium text-fg">{entry.name}</span>
            {entry.fixture ? <DevBadge /> : null}
          </span>
          <span className="block truncate font-mono text-xs text-muted">{entry.path}</span>
        </span>
        <span className="shrink-0 text-xs text-muted">{entry.branch ?? t("dashboard.noBranch")}</span>
      </button>
    </li>
  );
}

export function Dashboard() {
  const { t } = useTranslation();
  const entries = useRepositories((state) => state.entries);
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) => `${entry.name}\n${entry.path}`.toLocaleLowerCase().includes(needle));
  }, [entries, query]);

  if (entries.length === 0) {
    return (
      <EmptyState
        icon={<FolderGit2 size={40} strokeWidth={1.25} />}
        title={t("dashboard.empty.title")}
        description={t("dashboard.empty.description")}
      >
        <RepositoryActions />
        {import.meta.env.DEV ? (
          <Button className="border border-danger" onClick={() => void loadDevFixtures()}>
            {t("commands.items.loadFixtures")}
            <DevBadge />
          </Button>
        ) : null}
      </EmptyState>
    );
  }

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-semibold">{t("dashboard.title")}</h1>
        <RepositoryActions />
      </div>
      <label className="flex h-8 items-center gap-2 rounded border border-subtle bg-surface px-2 focus-within:border-accent">
        <Search size={14} className="text-muted" />
        <input
          type="search"
          className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
          placeholder={t("dashboard.search")}
          aria-label={t("dashboard.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {visible.length > 0 ? (
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {visible.map((entry) => (
            <RepositoryRow key={entry.path} entry={entry} />
          ))}
        </ul>
      ) : (
        <p className="py-8 text-center text-muted">{t("dashboard.noMatches")}</p>
      )}
    </div>
  );
}
