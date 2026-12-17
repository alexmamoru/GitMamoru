import { create } from "zustand";

/** What a tab needs to know about its repository. */
export interface TabRepository {
  /** Id of the repository in the application database. */
  repoId: number;
  /** Canonical root path; identifies the repository. */
  path: string;
  name: string;
}

export const SECTIONS = [
  "local",
  "remote",
  "tags",
  "stashes",
  "worktrees",
  "mergeRequests",
  "pipelines",
  "releases",
  "issues",
] as const;
export type SectionId = (typeof SECTIONS)[number];

/** UI state that belongs to one tab and survives switching away from it (TABS-2, TABS-3). */
export interface TabUi {
  collapsed: Partial<Record<SectionId, boolean>>;
  /** What the centre of the tab shows. */
  centre:
    | "graph"
    | "overview"
    | "diff"
    | "conflict"
    | "file"
    | "compare"
    | "editor"
    | "agent"
    | "mergeRequest"
    | "issue"
    | "pipeline"
    | "release";
}

export interface RepoTab extends TabRepository {
  id: string;
  ui: TabUi;
}

export type View =
  { kind: "home" } | { kind: "settings" } | { kind: "repo"; tabId: string };

interface TabsState {
  tabs: RepoTab[];
  view: View;
  /** Opens a tab for the repository, or activates the tab that already shows it. */
  open: (repository: TabRepository, activate?: boolean) => void;
  /** Removes a tab. Use `closeTab` from `app/repositoryActions` to also stop watching. */
  close: (tabId: string) => void;
  activate: (tabId: string) => void;
  /** Moves to the next (`1`) or previous (`-1`) tab, wrapping around. */
  cycle: (direction: 1 | -1) => void;
  /** Puts a tab at position `index` (clamped); the order is saved with the session. */
  move: (tabId: string, index: number) => void;
  showHome: () => void;
  showSettings: () => void;
  /** Back to the view the settings were opened from. */
  closeSettings: () => void;
  /** Where the settings were opened from. */
  beforeSettings: View;
  toggleSection: (tabId: string, section: SectionId) => void;
  setCentre: (tabId: string, centre: TabUi["centre"]) => void;
  /** Puts back how the tab of a repository looked. */
  setUi: (path: string, ui: TabUi) => void;
}

let nextTabId = 1;

export const useTabs = create<TabsState>((set, get) => ({
  tabs: [],
  view: { kind: "home" },
  beforeSettings: { kind: "home" },
  open: (repository, activate = true) => {
    const existing = get().tabs.find((tab) => tab.path === repository.path);
    if (existing) {
      if (activate) set({ view: { kind: "repo", tabId: existing.id } });
      return;
    }
    const tab: RepoTab = {
      ...repository,
      id: `tab-${String(nextTabId++)}`,
      ui: { collapsed: {}, centre: "graph" },
    };
    set((state) => ({
      tabs: [...state.tabs, tab],
      view: activate ? { kind: "repo", tabId: tab.id } : state.view,
    }));
  },
  close: (tabId) => {
    set((state) => {
      const index = state.tabs.findIndex((tab) => tab.id === tabId);
      if (index === -1) return state;
      const tabs = state.tabs.filter((tab) => tab.id !== tabId);
      const wasActive =
        state.view.kind === "repo" && state.view.tabId === tabId;
      if (!wasActive) return { tabs };
      // Focus moves to the tab that takes the closed tab's place, else the one before it.
      const neighbour = tabs[index] ?? tabs[index - 1];
      return {
        tabs,
        view: neighbour
          ? { kind: "repo", tabId: neighbour.id }
          : { kind: "home" },
      };
    });
  },
  activate: (tabId) => {
    if (get().tabs.some((tab) => tab.id === tabId))
      set({ view: { kind: "repo", tabId } });
  },
  cycle: (direction) => {
    const { tabs, view } = get();
    if (tabs.length === 0) return;
    const current =
      view.kind === "repo"
        ? tabs.findIndex((tab) => tab.id === view.tabId)
        : -1;
    const start = current === -1 ? (direction === 1 ? -1 : 0) : current;
    const next = tabs[(start + direction + tabs.length) % tabs.length];
    if (next) set({ view: { kind: "repo", tabId: next.id } });
  },
  move: (tabId, index) => {
    const tabs = [...get().tabs];
    const from = tabs.findIndex((tab) => tab.id === tabId);
    if (from === -1) return;
    const to = Math.max(0, Math.min(index, tabs.length - 1));
    if (to === from) return;
    const [tab] = tabs.splice(from, 1);
    if (tab) tabs.splice(to, 0, tab);
    set({ tabs });
  },
  showHome: () => {
    set({ view: { kind: "home" } });
  },
  showSettings: () => {
    const { view } = get();
    if (view.kind === "settings") return;
    set({ view: { kind: "settings" }, beforeSettings: view });
  },
  closeSettings: () => {
    const { beforeSettings: previous, tabs } = get();
    // The tab may have been closed meanwhile.
    const usable =
      previous.kind !== "repo" || tabs.some((tab) => tab.id === previous.tabId);
    set({ view: usable ? previous : { kind: "home" } });
  },
  toggleSection: (tabId, section) => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              ui: {
                ...tab.ui,
                collapsed: {
                  ...tab.ui.collapsed,
                  [section]: !tab.ui.collapsed[section],
                },
              },
            }
          : tab,
      ),
    }));
  },
  setUi: (path, ui) => {
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.path === path ? { ...tab, ui } : tab)),
    }));
  },
  setCentre: (tabId, centre) => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, ui: { ...tab.ui, centre } } : tab,
      ),
    }));
  },
}));

export function activeTab(
  state: Pick<TabsState, "tabs" | "view">,
): RepoTab | undefined {
  const { view } = state;
  return view.kind === "repo"
    ? state.tabs.find((tab) => tab.id === view.tabId)
    : undefined;
}
