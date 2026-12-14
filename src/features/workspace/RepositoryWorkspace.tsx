import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { closeTab } from "../../app/repositoryActions";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { SplitHandle } from "../../components/ui/SplitHandle";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import { DEFAULT_SETTINGS, PANEL_LIMITS } from "../../stores/settingsModel";
import type { RepoTab } from "../../stores/tabs";
import { RefsPanel } from "./RefsPanel";
import { RepositoryOverview } from "./RepositoryOverview";
import { Toolbar } from "./Toolbar";
import { WorkingTreePanel } from "./WorkingTreePanel";

/** One repository tab: toolbar and three resizable columns (ARCHITECTURE.md §8). */
export function RepositoryWorkspace({ tab }: { tab: RepoTab }) {
  const { t } = useTranslation();
  const { leftWidth, rightWidth, leftVisible, rightVisible, preview, update } = useSettings();
  const view = useRepoState((state) => state.repos[tab.path]);
  const refresh = useRepoState((state) => state.refresh);
  const snapshot = view?.snapshot ?? null;

  if (!snapshot) {
    if (view?.error) {
      return (
        <EmptyState
          icon={<AlertTriangle size={36} strokeWidth={1.25} />}
          title={t("workspace.unavailable", { name: tab.name })}
          description={`${t(`errors.${view.error.code}`)} ${view.error.detail ?? ""}`}
        >
          <Button className="border border-subtle" onClick={() => void refresh(tab.path)}>
            {t("common.retry")}
          </Button>
          <Button className="border border-subtle" onClick={() => { closeTab(tab.id); }}>
            {t("commands.items.closeTab")}
          </Button>
        </EmptyState>
      );
    }
    return <EmptyState title={t("common.loading")} />;
  }

  return (
    <div className="flex h-full flex-col">
      <Toolbar tab={tab} />
      {view?.error ? (
        <p role="alert" className="shrink-0 border-b border-danger px-3 py-1 text-xs text-danger">
          {t("workspace.refreshFailed")} {t(`errors.${view.error.code}`)}
        </p>
      ) : null}
      {view?.watch === "partial" || view?.watch === "off" ? (
        <p className="shrink-0 border-b border-subtle px-3 py-1 text-xs text-muted">{t(`workspace.watch.${view.watch}`)}</p>
      ) : null}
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
              onPreview={(width) => {
                preview({ leftWidth: width });
              }}
              onCommit={(width) => {
                update({ leftWidth: width });
              }}
            />
          </>
        ) : null}
        <main className="min-w-0 flex-1 bg-canvas">
          <RepositoryOverview snapshot={snapshot} />
        </main>
        {rightVisible ? (
          <>
            <SplitHandle
              side="right"
              label={t("workspace.resizeRight")}
              width={rightWidth}
              limits={PANEL_LIMITS.right}
              defaultWidth={DEFAULT_SETTINGS.rightWidth}
              onPreview={(width) => {
                preview({ rightWidth: width });
              }}
              onCommit={(width) => {
                update({ rightWidth: width });
              }}
            />
            <aside className="shrink-0 bg-surface" style={{ width: rightWidth }}>
              <WorkingTreePanel changes={snapshot.changes} />
            </aside>
          </>
        ) : null}
      </div>
    </div>
  );
}
