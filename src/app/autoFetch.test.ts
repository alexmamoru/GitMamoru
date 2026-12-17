import { describe, expect, it } from "vitest";

import { dueRepositories } from "./autoFetch";

describe("dueRepositories", () => {
  const last = new Map([
    ["/a", 0],
    ["/b", 50_000],
  ]);
  it("returns repositories whose interval has passed", () => {
    expect(dueRepositories(["/a", "/b"], 1, 60_000, last)).toEqual(["/a"]);
    expect(dueRepositories(["/a", "/b"], 1, 110_000, last)).toEqual([
      "/a",
      "/b",
    ]);
  });
  it("does nothing when turned off", () => {
    expect(dueRepositories(["/a"], 0, 1e12, last)).toEqual([]);
  });
});

describe("startAutoFetch", () => {
  it("fetches a repository as soon as it is opened, then waits", async () => {
    const { vi } = await import("vitest");
    const { syncActions } = await import("./syncActions");
    const { useGit } = await import("../stores/git");
    const { useRepoState } = await import("../stores/repoState");
    const { useSettings } = await import("../stores/settings");
    const { useTabs } = await import("../stores/tabs");
    const { startAutoFetch } = await import("./autoFetch");
    const fetch = vi
      .spyOn(syncActions, "backgroundFetch")
      .mockResolvedValue(undefined);
    useSettings.setState({ autoFetchMinutes: 5 });
    useGit.setState({
      state: { status: "ready", info: {} as never },
    });
    const stop = startAutoFetch();
    // Opened, but its remotes are not known yet: nothing.
    useTabs.setState({ tabs: [{ path: "/r" } as never] });
    expect(fetch).not.toHaveBeenCalled();
    useRepoState.setState({
      repos: { "/r": { remotes: [{ name: "origin" }] } as never },
    });
    expect(fetch).toHaveBeenCalledWith("/r");
    // Once only, until the interval.
    useRepoState.setState({
      repos: { "/r": { remotes: [{ name: "origin" }] } as never },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    // Closed and opened again at once, as when a profile is switched back.
    const { tabs } = useTabs.getState();
    useTabs.setState({ tabs: [] });
    useTabs.setState({ tabs });
    expect(fetch).toHaveBeenCalledTimes(1);
    const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 90_000);
    useTabs.setState({ tabs: [] });
    useTabs.setState({ tabs });
    expect(fetch).toHaveBeenCalledTimes(2);
    later.mockRestore();
    stop();
    fetch.mockRestore();
  });
});
