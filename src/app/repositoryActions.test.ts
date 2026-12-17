import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { tabsSave } = vi.hoisted(() => ({
  tabsSave: vi.fn(() => Promise.resolve()),
}));
vi.mock(import("../services/ipc"), async (original) => ({
  ...(await original()),
  ipc: { ...(await original()).ipc, tabsSave },
}));

import { useTabs } from "../stores/tabs";
import { useProfiles } from "../stores/profiles";
import { persistTabs } from "./repositoryActions";

let stop: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  tabsSave.mockClear();
  useTabs.setState({ tabs: [], view: { kind: "home" } });
  useProfiles.setState({ active: 1 });
  stop = persistTabs();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("persistTabs", () => {
  it("does not overwrite the saved session when only the view changes without tabs", () => {
    useTabs.getState().showSettings();
    useTabs.getState().showHome();
    vi.advanceTimersByTime(1000);
    expect(tabsSave).not.toHaveBeenCalled();
  });

  it("saves open tabs and the active one, debounced", () => {
    useTabs.getState().open({ repoId: 7, path: "/a", name: "a" });
    useTabs.getState().open({ repoId: 9, path: "/b", name: "b" });
    vi.advanceTimersByTime(1000);
    expect(tabsSave).toHaveBeenCalledTimes(1);
    expect(tabsSave).toHaveBeenCalledWith(1, [7, 9], 9);
  });

  it("saves an empty list when the last tab is closed", () => {
    useTabs.getState().open({ repoId: 7, path: "/a", name: "a" });
    vi.advanceTimersByTime(1000);
    useTabs.getState().close(useTabs.getState().tabs[0]!.id);
    vi.advanceTimersByTime(1000);
    expect(tabsSave).toHaveBeenLastCalledWith(1, [], null);
  });
});
