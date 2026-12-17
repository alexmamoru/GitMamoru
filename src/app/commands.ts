/**
 * Application commands: the single list behind the command palette, the
 * global keyboard shortcuts and the shortcut table in the settings.
 * A feature adds its commands here when it is implemented.
 */
import { gitReady, useGit } from "../stores/git";
import { useGraph } from "../stores/graph";
import { notifyInfo } from "../stores/notifications";
import i18n from "../i18n";
import { useSettings } from "../stores/settings";
import { nextZoom } from "../stores/settingsModel";
import { activeTab, useTabs } from "../stores/tabs";
import { useUi } from "../stores/ui";
import {
  requestCloseTab,
  pickAndOpenRepository,
  refreshActiveRepository,
} from "./repositoryActions";
import { undoActions } from "./undoActions";
import { currentFinder } from "../features/find/finders";
import { useTerminalUi } from "../stores/terminalUi";

export interface Command {
  id: string;
  /** Translation key of the command's name. */
  titleKey: string;
  shortcut?: string;
  /** Further key combinations for the same command, e.g. on the numeric keypad. */
  alternatives?: string[];
  /** The shortcut is left to text fields when one has the focus (Ctrl+Z). */
  notInText?: boolean;
  /** Whether the command can run right now. Defaults to always. */
  enabled?: () => boolean;
  run: () => void;
}

const tabs = () => useTabs.getState();
const settings = () => useSettings.getState();
const hasGit = () => gitReady(useGit.getState());

function activeGraph() {
  const tab = activeTab(tabs());
  return tab
    ? { path: tab.path, view: useGraph.getState().graphs[tab.path] }
    : null;
}

function hasFilter(): boolean {
  const filter = activeGraph()?.view?.query.filter;
  return Boolean(
    filter && (filter.author ?? filter.text ?? filter.since ?? filter.until),
  );
}

function graphVisible(): boolean {
  return activeTab(tabs())?.ui.centre === "graph";
}

function zoom(direction: 1 | -1 | 0) {
  settings().update({ graphZoom: nextZoom(settings().graphZoom, direction) });
}

function revealMatch(forward: boolean) {
  const graph = activeGraph();
  if (!graph) return;
  void useGraph
    .getState()
    .revealMatch(graph.path, forward)
    .then((found) => {
      if (!found) notifyInfo(i18n.t("graph.filter.noMoreMatches"));
    });
}

const COMMANDS: Command[] = [
  {
    id: "palette.open",
    titleKey: "commands.items.openPalette",
    shortcut: "Ctrl+P",
    run: () => {
      useUi.getState().setPaletteOpen(true);
    },
  },
  {
    id: "repo.open",
    titleKey: "commands.items.openRepository",
    shortcut: "Ctrl+O",
    enabled: hasGit,
    run: () => void pickAndOpenRepository(),
  },
  {
    id: "repo.clone",
    titleKey: "commands.items.cloneRepository",
    enabled: hasGit,
    run: () => {
      useUi.getState().openDialog("clone");
    },
  },
  {
    id: "repo.init",
    titleKey: "commands.items.initRepository",
    enabled: hasGit,
    run: () => {
      useUi.getState().openDialog("init");
    },
  },
  {
    id: "repo.refresh",
    titleKey: "commands.items.refresh",
    shortcut: "F5",
    enabled: () => activeTab(tabs()) !== undefined,
    run: refreshActiveRepository,
  },
  {
    id: "repo.undo",
    titleKey: "commands.items.undo",
    shortcut: "Ctrl+Z",
    notInText: true,
    enabled: () => activeTab(tabs()) !== undefined,
    run: () => {
      const tab = activeTab(tabs());
      if (tab) void undoActions.undo(tab.path);
    },
  },
  {
    id: "repo.redo",
    titleKey: "commands.items.redo",
    shortcut: "Ctrl+Shift+Z",
    alternatives: ["Ctrl+Y"],
    notInText: true,
    enabled: () => activeTab(tabs()) !== undefined,
    run: () => {
      const tab = activeTab(tabs());
      if (tab) void undoActions.redo(tab.path);
    },
  },
  {
    id: "terminal.toggle",
    titleKey: "commands.items.terminal",
    shortcut: "Ctrl+`",
    enabled: () => activeTab(tabs()) !== undefined,
    run: () => {
      const tab = activeTab(tabs());
      if (tab) useTerminalUi.getState().toggle(tab.path);
    },
  },
  {
    id: "graph.search",
    titleKey: "commands.items.searchCommits",
    shortcut: "Ctrl+F",
    enabled: () => currentFinder() !== undefined || graphVisible(),
    run: () => {
      const finder = currentFinder();
      if (finder) finder.open();
      else useUi.getState().focusSearch();
    },
  },
  {
    id: "graph.nextMatch",
    titleKey: "commands.items.nextMatch",
    shortcut: "F3",
    enabled: () => currentFinder() !== undefined || hasFilter(),
    run: () => {
      const finder = currentFinder();
      if (finder) finder.step(1);
      else revealMatch(true);
    },
  },
  {
    id: "graph.previousMatch",
    titleKey: "commands.items.previousMatch",
    shortcut: "Shift+F3",
    enabled: () => currentFinder() !== undefined || hasFilter(),
    run: () => {
      const finder = currentFinder();
      if (finder) finder.step(-1);
      else revealMatch(false);
    },
  },
  {
    id: "graph.zoomIn",
    titleKey: "commands.items.zoomIn",
    shortcut: "Ctrl+=",
    alternatives: ["Ctrl+Shift+=", "Ctrl+NumpadAdd"],
    enabled: graphVisible,
    run: () => {
      zoom(1);
    },
  },
  {
    id: "graph.zoomOut",
    titleKey: "commands.items.zoomOut",
    shortcut: "Ctrl+-",
    alternatives: ["Ctrl+NumpadSubtract"],
    enabled: graphVisible,
    run: () => {
      zoom(-1);
    },
  },
  {
    id: "graph.zoomReset",
    titleKey: "commands.items.zoomReset",
    shortcut: "Ctrl+0",
    alternatives: ["Ctrl+Numpad0"],
    enabled: graphVisible,
    run: () => {
      zoom(0);
    },
  },
  {
    id: "view.overview",
    titleKey: "commands.items.toggleOverview",
    enabled: () => activeTab(tabs()) !== undefined,
    run: () => {
      const tab = activeTab(tabs());
      if (tab)
        tabs().setCentre(
          tab.id,
          tab.ui.centre === "graph" ? "overview" : "graph",
        );
    },
  },
  {
    id: "view.dashboard",
    titleKey: "commands.items.showDashboard",
    shortcut: "Ctrl+Shift+H",
    run: () => {
      tabs().showHome();
    },
  },
  {
    id: "view.settings",
    titleKey: "commands.items.openSettings",
    shortcut: "Ctrl+,",
    run: () => {
      tabs().showSettings();
    },
  },
  {
    id: "profile.manage",
    titleKey: "commands.items.manageProfiles",
    run: () => {
      useUi.getState().setSettingsSection("profiles");
      tabs().showSettings();
    },
  },
  {
    id: "tab.close",
    titleKey: "commands.items.closeTab",
    shortcut: "Ctrl+W",
    enabled: () => activeTab(tabs()) !== undefined,
    run: () => {
      const tab = activeTab(tabs());
      if (tab) requestCloseTab(tab.id);
    },
  },
  {
    id: "tab.next",
    titleKey: "commands.items.nextTab",
    shortcut: "Ctrl+Tab",
    enabled: () => tabs().tabs.length > 0,
    run: () => {
      tabs().cycle(1);
    },
  },
  {
    id: "tab.previous",
    titleKey: "commands.items.previousTab",
    shortcut: "Ctrl+Shift+Tab",
    enabled: () => tabs().tabs.length > 0,
    run: () => {
      tabs().cycle(-1);
    },
  },
  {
    id: "tab.moveLeft",
    titleKey: "commands.items.moveTabLeft",
    shortcut: "Ctrl+Shift+PageUp",
    enabled: () => activeTab(tabs()) !== undefined,
    run: () => {
      moveActiveTab(-1);
    },
  },
  {
    id: "tab.moveRight",
    titleKey: "commands.items.moveTabRight",
    shortcut: "Ctrl+Shift+PageDown",
    enabled: () => activeTab(tabs()) !== undefined,
    run: () => {
      moveActiveTab(1);
    },
  },
  {
    id: "panel.left.toggle",
    titleKey: "commands.items.toggleLeftPanel",
    shortcut: "Ctrl+B",
    run: () => {
      settings().update({ leftVisible: !settings().leftVisible });
    },
  },
  {
    id: "panel.right.toggle",
    titleKey: "commands.items.toggleRightPanel",
    shortcut: "Ctrl+Alt+B",
    run: () => {
      settings().update({ rightVisible: !settings().rightVisible });
    },
  },
  {
    id: "theme.toggle",
    titleKey: "commands.items.toggleTheme",
    run: () => {
      settings().update({
        theme: settings().theme === "dark" ? "light" : "dark",
      });
    },
  },
];

export function allCommands(): readonly Command[] {
  return COMMANDS;
}

/** The shortcut in use: the user's choice when there is one (SET-8). */
export function effectiveShortcut(command: Command): string | undefined {
  const overrides = useSettings.getState().shortcuts;
  if (command.id in overrides) return overrides[command.id] ?? undefined;
  return command.shortcut;
}

/** Every key combination that runs `command`; alternatives only with the default. */
export function commandKeys(command: Command): string[] {
  const overridden = command.id in useSettings.getState().shortcuts;
  const main = effectiveShortcut(command);
  return [
    ...(main ? [main] : []),
    ...(overridden ? [] : (command.alternatives ?? [])),
  ];
}

/** The command that already uses `shortcut`, other than `except`. */
export function commandUsing(
  shortcut: string,
  except: string,
): Command | undefined {
  return COMMANDS.find(
    (command) => command.id !== except && commandKeys(command).includes(shortcut),
  );
}

export function isEnabled(command: Command): boolean {
  return command.enabled?.() ?? true;
}

/**
 * Commands whose translated title contains every word of the query, in the
 * given order of the command list.
 */
export function filterCommands<T extends { title: string }>(
  commands: readonly T[],
  query: string,
): T[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((command) => {
    const title = command.title.toLocaleLowerCase();
    return words.every((word) => title.includes(word));
  });
}

/** Moves the active tab one place left (`-1`) or right (`1`). */
function moveActiveTab(step: 1 | -1) {
  const state = tabs();
  const tab = activeTab(state);
  if (!tab) return;
  state.move(tab.id, state.tabs.indexOf(tab) + step);
}
