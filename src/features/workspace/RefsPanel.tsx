import { ChevronDown, ChevronRight, Cloud } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { useRepoState } from "../../stores/repoState";
import { type RepoTab, SECTIONS, type SectionId, useTabs } from "../../stores/tabs";

/** Phase in which each section gets its full content. */
const SECTION_PHASE: Record<SectionId, number> = {
  local: 3,
  remote: 3,
  worktrees: 6,
  mergeRequests: 7,
  issues: 7,
};

function RemoteList({ path }: { path: string }) {
  const { t } = useTranslation();
  const remotes = useRepoState((state) => state.repos[path]?.remotes);
  if (!remotes) return <p className="px-7 pb-3 text-xs text-muted">{t("common.loading")}</p>;
  if (remotes.length === 0) return <p className="px-7 pb-3 text-xs text-muted">{t("workspace.noRemotes")}</p>;
  return (
    <ul className="pb-2">
      {remotes.map((remote) => (
        <li
          key={remote.name}
          className="flex h-6 items-center gap-1.5 px-7 text-xs"
          title={[remote.fetchUrl, remote.pushUrl].filter(Boolean).join("\n")}
        >
          <Cloud size={12} className="shrink-0 text-muted" />
          <span className="truncate">{remote.name}</span>
        </li>
      ))}
      <li className="px-7 pt-1 text-xs text-muted">{t("workspace.remoteBranchesLater")}</li>
    </ul>
  );
}

/** Left panel: collapsible sections for branches, remotes, worktrees and GitLab items. */
export function RefsPanel({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const toggleSection = useTabs((state) => state.toggleSection);
  const remoteCount = useRepoState((state) => state.repos[tab.path]?.remotes?.length);

  const content = (section: SectionId): ReactNode =>
    section === "remote" ? (
      <RemoteList path={tab.path} />
    ) : (
      <p className="px-7 pb-3 text-xs text-muted">{t("common.unavailable", { phase: SECTION_PHASE[section] })}</p>
    );

  return (
    <nav aria-label={t("workspace.refs")} className="h-full overflow-y-auto py-1">
      {SECTIONS.map((section) => {
        const collapsed = tab.ui.collapsed[section] ?? false;
        const available = section === "remote";
        return (
          <section key={section} className="border-b border-subtle">
            <button
              type="button"
              aria-expanded={!collapsed}
              className="flex h-8 w-full items-center gap-1.5 px-2 text-left text-xs font-semibold uppercase tracking-wide text-muted hover:text-fg"
              onClick={() => {
                toggleSection(tab.id, section);
              }}
            >
              {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              <span className="flex-1 truncate">{t(`workspace.sections.${section}`)}</span>
              {available && remoteCount !== undefined ? <span className="text-fg">{remoteCount}</span> : null}
              {available ? null : <PhaseBadge phase={SECTION_PHASE[section]} />}
            </button>
            {collapsed ? null : content(section)}
          </section>
        );
      })}
    </nav>
  );
}
