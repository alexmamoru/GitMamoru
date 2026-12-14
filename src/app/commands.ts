/**
 * Application commands: the single list behind the command palette, the
 * global keyboard shortcuts and the shortcut table in the settings.
 * A feature adds its commands here when it is implemented.
 */
import { useRepositories } from "../stores/repositories";
import { useSettings } from "../stores/settings";
import { activeTab, useTabs } from "../stores/tabs";
import { useUi } from "../stores/ui";

export interface Command {
  id: string;
  /** Translation key of the command's name. */
  titleKey: string;
  shortcut?: string;
  /** Development-only command, labelled as such in the palette. */
  dev?: boolean;
  /** Whether the command can run right now. Defaults to always. */
  enabled?: () => boolean;
  run: () => void;
}

const tabs = () => useTabs.getState();
const settings = () => useSettings.getState();

const COMMANDS: Command[] = [
  {
    id: "palette.open",
    titleKey: "commands.items.openPalette",
    shortcut: "Ctrl+P",
    run: () => useUi.getState().setPaletteOpen(true),
  },
  {
    id: "view.dashboard",
    titleKey: "commands.items.showDashboard",
    shortcut: "Ctrl+Shift+H",
    run: () => tabs().showHome(),
  },
  {
    id: "view.settings",
    titleKey: "commands.items.openSettings",
    shortcut: "Ctrl+,",
    run: () => tabs().showSettings(),
  },
  {
    id: "tab.close",
    titleKey: "commands.items.closeTab",
    shortcut: "Ctrl+W",
    enabled: () => activeTab(tabs()) !== undefined,
    run: () => {
      const tab = activeTab(tabs());
      if (tab) tabs().close(tab.id);
    },
  },
  {
    id: "tab.next",
    titleKey: "commands.items.nextTab",
    shortcut: "Ctrl+Tab",
    enabled: () => tabs().tabs.length > 0,
    run: () => tabs().cycle(1),
  },
  {
    id: "tab.previous",
    titleKey: "commands.items.previousTab",
    shortcut: "Ctrl+Shift+Tab",
    enabled: () => tabs().tabs.length > 0,
    run: () => tabs().cycle(-1),
  },
  {
    id: "panel.left.toggle",
    titleKey: "commands.items.toggleLeftPanel",
    shortcut: "Ctrl+B",
    run: () => settings().update({ leftVisible: !settings().leftVisible }),
  },
  {
    id: "panel.right.toggle",
    titleKey: "commands.items.toggleRightPanel",
    shortcut: "Ctrl+Alt+B",
    run: () => settings().update({ rightVisible: !settings().rightVisible }),
  },
  {
    id: "theme.toggle",
    titleKey: "commands.items.toggleTheme",
    run: () => settings().update({ theme: settings().theme === "dark" ? "light" : "dark" }),
  },
];

if (import.meta.env.DEV) {
  COMMANDS.push({
    id: "dev.fixtures.load",
    titleKey: "commands.items.loadFixtures",
    dev: true,
    run: () => void loadDevFixtures(),
  });
}

/** Puts the development fixtures on the dashboard. Does nothing in release builds. */
export async function loadDevFixtures() {
  if (!import.meta.env.DEV) return;
  const { FIXTURE_REPOSITORIES } = await import("../dev/fixtures");
  useRepositories.getState().setEntries(FIXTURE_REPOSITORIES);
  tabs().showHome();
}

export function allCommands(): readonly Command[] {
  return COMMANDS;
}

export function isEnabled(command: Command): boolean {
  return command.enabled?.() ?? true;
}

/**
 * Commands whose translated title contains every word of the query, in the
 * given order of the command list.
 */
export function filterCommands<T extends { title: string }>(commands: readonly T[], query: string): T[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((command) => {
    const title = command.title.toLocaleLowerCase();
    return words.every((word) => title.includes(word));
  });
}
