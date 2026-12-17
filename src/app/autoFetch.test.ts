import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useGit } from "../stores/git";
import { useRepoState } from "../stores/repoState";
import { useSettings } from "../stores/settings";
import { useTabs } from "../stores/tabs";
import { startAutoFetch } from "./autoFetch";
import { syncActions } from "./syncActions";

const fetch = vi.spyOn(syncActions, "backgroundFetch");
let stop = () => {};

const tabs = (...paths: string[]) =>
  paths.map((path) => ({ id: path, path }) as never);
const show = (path: string) => {
  useTabs.setState({ view: { kind: "repo", tabId: path } });
};
const fetched = () => fetch.mock.calls.map(([path]) => path);

beforeEach(() => {
  vi.useFakeTimers();
  fetch.mockReset().mockResolvedValue(undefined);
  useSettings.setState({ autoFetchMinutes: 5 });
  useGit.setState({ state: { status: "ready", info: {} as never } });
  const remote = { remotes: [{ name: "origin" }] } as never;
  useRepoState.setState({ repos: { "/b": remote } });
  useTabs.setState({ tabs: tabs("/a", "/b"), view: { kind: "home" } });
  stop = startAutoFetch();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("startAutoFetch", () => {
  it("fetches only the repository in front, once it is read, then regularly", () => {
    expect(fetched()).toEqual([]);
    show("/a");
    expect(fetched()).toEqual([]);
    useRepoState.setState({
      repos: {
        ...useRepoState.getState().repos,
        "/a": { remotes: [{ name: "origin" }] } as never,
      },
    });
    expect(fetched()).toEqual(["/a"]);
    vi.advanceTimersByTime(4 * 60_000);
    expect(fetched()).toEqual(["/a"]);
    vi.advanceTimersByTime(90_000);
    expect(fetched()).toEqual(["/a", "/a"]);

    // Another tab when it comes to the front; going back does not repeat it.
    show("/b");
    show("/a");
    show("/b");
    expect(fetched()).toEqual(["/a", "/a", "/b"]);
    vi.advanceTimersByTime(6 * 60_000);
    expect(fetched()).toEqual(["/a", "/a", "/b", "/b"]);
    show("/a");
    expect(fetched()).toEqual(["/a", "/a", "/b", "/b", "/a"]);
  });

  it("does nothing when turned off", () => {
    useSettings.setState({ autoFetchMinutes: 0 });
    vi.advanceTimersByTime(3_600_000);
    show("/b");
    expect(fetched()).toEqual([]);
  });
});
