import { FileDiff, GitGraph } from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "../../components/ui/EmptyState";
import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { SplitHandle } from "../../components/ui/SplitHandle";
import { useSettings } from "../../stores/settings";
import { DEFAULT_SETTINGS, PANEL_LIMITS } from "../../stores/settingsModel";
import type { RepoTab } from "../../stores/tabs";
import { RefsPanel } from "./RefsPanel";
import { Toolbar } from "./Toolbar";

/** One repository tab: toolbar and three resizable columns (ARCHITECTURE.md §8). */
export function RepositoryWorkspace({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const { leftWidth, rightWidth, leftVisible, rightVisible, preview, update } = useSettings();

  return (
    <div className="flex h-full flex-col">
      {tab.fixture ? (
        <p role="note" className="shrink-0 bg-danger px-3 py-1 text-center text-xs font-medium text-accent-contrast">
          {t("workspace.fixtureBanner")}
        </p>
      ) : null}
      <Toolbar tab={tab} />
      <div className="flex min-h-0 flex-1">
        {leftVisible ? (
          <>
            <aside className="shrink-0 bg-surface" style={{ width: leftWidth }}>
              <RefsPanel tab={tab} />
            </aside>
            <SplitHandle
              side="left"
              label={t("workspace.resizeLeft")}
              width={leftWidth}
              limits={PANEL_LIMITS.left}
              defaultWidth={DEFAULT_SETTINGS.leftWidth}
              onPreview={(width) => preview({ leftWidth: width })}
              onCommit={(width) => update({ leftWidth: width })}
            />
          </>
        ) : null}
        <main className="min-w-0 flex-1 bg-canvas">
          <EmptyState
            icon={<GitGraph size={40} strokeWidth={1.25} />}
            title={t("workspace.graph.title")}
            description={t("workspace.graph.description")}
          >
            <PhaseBadge phase={3} />
          </EmptyState>
        </main>
        {rightVisible ? (
          <>
            <SplitHandle
              side="right"
              label={t("workspace.resizeRight")}
              width={rightWidth}
              limits={PANEL_LIMITS.right}
              defaultWidth={DEFAULT_SETTINGS.rightWidth}
              onPreview={(width) => preview({ rightWidth: width })}
              onCommit={(width) => update({ rightWidth: width })}
            />
            <aside className="shrink-0 bg-surface" style={{ width: rightWidth }}>
              <EmptyState
                icon={<FileDiff size={32} strokeWidth={1.25} />}
                title={t("workspace.details.title")}
                description={t("workspace.details.description")}
              >
                <PhaseBadge phase={4} />
              </EmptyState>
            </aside>
          </>
        ) : null}
      </div>
    </div>
  );
}
