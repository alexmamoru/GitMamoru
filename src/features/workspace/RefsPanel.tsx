import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { type RepoTab, SECTIONS, type SectionId, useTabs } from "../../stores/tabs";

/** Phase in which each section gets its content. */
const SECTION_PHASE: Record<SectionId, number> = {
  local: 3,
  remote: 3,
  worktrees: 6,
  mergeRequests: 7,
  issues: 7,
};

/** Left panel: collapsible sections for branches, remotes, worktrees and GitLab items. */
export function RefsPanel({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const toggleSection = useTabs((state) => state.toggleSection);

  return (
    <nav aria-label={t("workspace.refs")} className="h-full overflow-y-auto py-1">
      {SECTIONS.map((section) => {
        const collapsed = tab.ui.collapsed[section] ?? false;
        const phase = SECTION_PHASE[section];
        return (
          <section key={section} className="border-b border-subtle">
            <button
              type="button"
              aria-expanded={!collapsed}
              className="flex h-8 w-full items-center gap-1.5 px-2 text-left text-xs font-semibold uppercase tracking-wide text-muted hover:text-fg"
              onClick={() => toggleSection(tab.id, section)}
            >
              {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              <span className="flex-1 truncate">{t(`workspace.sections.${section}`)}</span>
              <PhaseBadge phase={phase} />
            </button>
            {collapsed ? null : <p className="px-7 pb-3 text-xs text-muted">{t("common.unavailable", { phase })}</p>}
          </section>
        );
      })}
    </nav>
  );
}
