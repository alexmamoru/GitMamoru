import { beforeEach, describe, expect, it } from "vitest";

import { type TabRepository, activeTab, useTabs } from "./tabs";

let nextId = 1;
const repo = (name: string): TabRepository => ({
  repoId: nextId++,
  path: `/r/${name}`,
  name,
});
const state = () => useTabs.getState();
const activeName = () => activeTab(state())?.name;

beforeEach(() => useTabs.setState({ tabs: [], view: { kind: "home" } }));

describe("tabs store", () => {
  it("opens a tab and activates it", () => {
    state().open(repo("a"));
    expect(state().tabs).toHaveLength(1);
    expect(activeName()).toBe("a");
  });

  it("can open in the background", () => {
    state().open(repo("a"));
    state().open(repo("b"), false);
    expect(state().tabs).toHaveLength(2);
    expect(activeName()).toBe("a");
  });

  it("does not open the same repository twice", () => {
    state().open(repo("a"));
    state().open(repo("b"));
    state().open(repo("a"));
    expect(state().tabs.map((t) => t.name)).toEqual(["a", "b"]);
    expect(activeName()).toBe("a");
  });

  it("closing the active tab activates its right neighbour, then the left one, then home", () => {
    ["a", "b", "c"].forEach((n) => state().open(repo(n)));
    state().activate(state().tabs[1]!.id);
    state().close(state().tabs[1]!.id);
    expect(activeName()).toBe("c");
    state().close(state().tabs[1]!.id);
    expect(activeName()).toBe("a");
    state().close(state().tabs[0]!.id);
    expect(state().view).toEqual({ kind: "home" });
  });

  it("closing a background tab keeps the current view", () => {
    ["a", "b"].forEach((n) => state().open(repo(n)));
    state().close(state().tabs[0]!.id);
    expect(activeName()).toBe("b");
    state().showSettings();
    state().close(state().tabs[0]!.id);
    expect(state().view).toEqual({ kind: "settings" });
  });

  it("ignores unknown tab ids", () => {
    state().open(repo("a"));
    state().close("nope");
    state().activate("nope");
    expect(state().tabs).toHaveLength(1);
    expect(activeName()).toBe("a");
  });

  it("cycles through tabs in both directions with wrap-around", () => {
    ["a", "b", "c"].forEach((n) => state().open(repo(n)));
    state().cycle(1);
    expect(activeName()).toBe("a");
    state().cycle(-1);
    expect(activeName()).toBe("c");
    state().cycle(-1);
    expect(activeName()).toBe("b");
  });

  it("cycles from a non-repository view into the first or last tab", () => {
    ["a", "b"].forEach((n) => state().open(repo(n)));
    state().showHome();
    state().cycle(1);
    expect(activeName()).toBe("a");
    state().showHome();
    state().cycle(-1);
    expect(activeName()).toBe("b");
    useTabs.setState({ tabs: [], view: { kind: "home" } });
    state().cycle(1);
    expect(state().view).toEqual({ kind: "home" });
  });

  it("keeps section state per tab", () => {
    ["a", "b"].forEach((n) => state().open(repo(n)));
    const [a, b] = state().tabs;
    state().toggleSection(a!.id, "remote");
    expect(state().tabs[0]!.ui.collapsed.remote).toBe(true);
    expect(state().tabs[1]!.ui.collapsed.remote).toBeUndefined();
    state().activate(b!.id);
    state().activate(a!.id);
    expect(state().tabs[0]!.ui.collapsed.remote).toBe(true);
    state().toggleSection(a!.id, "remote");
    expect(state().tabs[0]!.ui.collapsed.remote).toBe(false);
  });
});

describe("move", () => {
  it("puts a tab at a new position, clamped", () => {
    useTabs.setState({ tabs: [], view: { kind: "home" } });
    for (const name of ["a", "b", "c"]) {
      useTabs
        .getState()
        .open({ repoId: name.charCodeAt(0), path: `/${name}`, name }, false);
    }
    const ids = () => useTabs.getState().tabs.map((tab) => tab.name);
    const id = (name: string) =>
      useTabs.getState().tabs.find((tab) => tab.name === name)?.id ?? "";
    useTabs.getState().move(id("a"), 2);
    expect(ids()).toEqual(["b", "c", "a"]);
    useTabs.getState().move(id("a"), -5);
    expect(ids()).toEqual(["a", "b", "c"]);
  });
});

describe("settings", () => {
  it("closing goes back to where they were opened from", () => {
    useTabs.setState({ tabs: [], view: { kind: "home" } });
    state().open(repo("a"));
    const tabId = state().tabs[0]?.id ?? "";
    state().showSettings();
    expect(state().view.kind).toBe("settings");
    state().closeSettings();
    expect(state().view).toEqual({ kind: "repo", tabId });
    // A tab closed meanwhile: back home.
    state().showSettings();
    state().close(tabId);
    state().closeSettings();
    expect(state().view).toEqual({ kind: "home" });
  });
});
