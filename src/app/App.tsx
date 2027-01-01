import { FolderPicker } from "./FolderPicker";
import { useEffect, useState } from "react";

import { CloneDialog } from "../features/repositories/CloneDialog";
import { Dashboard } from "../features/repositories/Dashboard";
import { InitDialog } from "../features/repositories/InitDialog";
import { AskpassDialog } from "../features/sync/AskpassDialog";
import { SettingsView } from "../features/settings/SettingsView";
import { RepositoryWorkspace } from "../features/workspace/RepositoryWorkspace";
import { toAppError } from "../services/ipc";
import { activeTab, useTabs } from "../stores/tabs";
import type { AppError } from "../types/generated/AppError";
import { boot } from "./boot";
import { CommandPalette } from "./CommandPalette";
import { FatalError } from "./FatalError";
import { RestartDialog } from "./RestartDialog";
import { SwitchProfileDialog } from "./ProfileMenu";
import { useProfiles } from "../stores/profiles";
import { StatusBar } from "./StatusBar";
import { CloseTabDialog } from "./CloseTabDialog";
import { TabStrip } from "./TabStrip";
import { Toasts } from "./Toasts";
import { useGlobalShortcuts } from "./useGlobalShortcuts";

function MainView() {
  const kind = useTabs((state) => state.view.kind);
  const tab = useTabs(activeTab);
  const profile = useProfiles((state) => state.active);
  if (kind === "settings") return <SettingsView />;
  // `key` gives every tab its own component state, so nothing leaks between repositories.
  if (tab) return <RepositoryWorkspace key={tab.id} tab={tab} />;
  // The dashboard of another profile starts afresh.
  return <Dashboard key={profile} />;
}

function Shell() {
  useGlobalShortcuts();
  return (
    <div className="flex h-full flex-col">
      <TabStrip />
      <div className="min-h-0 flex-1">
        <MainView />
      </div>
      <StatusBar />
      <CommandPalette />
      <CloneDialog />
      <InitDialog />
      <FolderPicker />
      <AskpassDialog />
      <CloseTabDialog />
      <SwitchProfileDialog />
      <RestartDialog />
      <Toasts />
    </div>
  );
}

export function App() {
  const [state, setState] = useState<"loading" | "ready" | AppError>("loading");

  useEffect(() => {
    boot().then(
      () => setState("ready"),
      (error: unknown) => setState(toAppError(error)),
    );
  }, []);

  if (state === "loading") return null;
  if (state === "ready") return <Shell />;
  return <FatalError error={state} />;
}
