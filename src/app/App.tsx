import { useTranslation } from "react-i18next";

import { EmptyState } from "../components/ui/EmptyState";
import { StatusBar } from "./StatusBar";

/** Names an empty layout region. Regions get their content in Phase 1. */
function RegionLabel({ children }: { children: string }) {
  return <span className="px-3 text-xs uppercase tracking-wide text-muted">{children}</span>;
}

/**
 * Application frame: the layout regions described in ARCHITECTURE.md §8.
 * Phase 0 only establishes the frame; no region contains controls yet.
 */
export function App() {
  const { t } = useTranslation();

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-9 shrink-0 items-center border-b border-subtle bg-surface">
        <RegionLabel>{t("shell.regions.tabs")}</RegionLabel>
      </header>
      <div className="flex h-11 shrink-0 items-center border-b border-subtle bg-surface">
        <RegionLabel>{t("shell.regions.toolbar")}</RegionLabel>
      </div>
      <div className="flex min-h-0 flex-1">
        <aside className="w-64 shrink-0 border-r border-subtle bg-surface py-3">
          <RegionLabel>{t("shell.regions.refs")}</RegionLabel>
        </aside>
        <main className="min-w-0 flex-1 bg-canvas">
          <EmptyState
            title={t("shell.noRepository.title")}
            description={t("shell.noRepository.description")}
          />
        </main>
        <aside className="w-80 shrink-0 border-l border-subtle bg-surface py-3">
          <RegionLabel>{t("shell.regions.details")}</RegionLabel>
        </aside>
      </div>
      <StatusBar />
    </div>
  );
}
