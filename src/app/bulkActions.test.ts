import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  fetched: [] as string[],
  pulled: [] as string[],
  running: 0,
  most: 0,
}));
vi.mock(import("../services/ipc"), async (original) => {
  const real = await original();
  const begin = (list: string[], kind: "fetch" | "pull", path: string) => {
    list.push(path);
    calls.running += 1;
    calls.most = Math.max(calls.most, calls.running);
    const id = calls.fetched.length + calls.pulled.length;
    setTimeout(() => {
      calls.running -= 1;
      const failed = path === "/bad";
      handleSyncTask({
        id,
        kind,
        target: path,
        state: failed ? "failed" : "succeeded",
        progress: null,
        error: failed
          ? { code: "auth_failed", message: "", detail: "secret detail" }
          : null,
      } as never);
    }, 1);
    return Promise.resolve(id);
  };
  return {
    ...real,
    ipc: {
      ...real.ipc,
      remoteFetch: (path: string) => begin(calls.fetched, "fetch", path),
      remotePull: (path: string) => begin(calls.pulled, "pull", path),
      repoSummary: (path: string) =>
        Promise.resolve({
          head: { kind: path === "/loose" ? "detached" : "branch" },
          upstream: path === "/local" ? null : { gone: false },
          operation: null,
        } as never),
    },
  };
});

import { useNotifications } from "../stores/notifications";
import { useProfiles } from "../stores/profiles";
import { fetchMany, pullMany } from "./bulkActions";
import { handleSyncTask } from "./syncActions";

const records = (...paths: string[]) =>
  paths.map((path, id) => ({
    id,
    path,
    name: path.slice(1),
    lastOpenedAt: null,
    favorite: false,
    groupId: null,
  }));

beforeEach(() => {
  calls.fetched = [];
  calls.pulled = [];
  calls.most = 0;
  useNotifications.setState({ items: [] });
  useProfiles.setState({ active: 1 });
});

describe("actions on several repositories", () => {
  it("fetches a few at a time and ends with one message", async () => {
    await fetchMany(records("/a", "/b", "/c", "/d", "/e", "/f"));
    expect(calls.fetched).toHaveLength(6);
    expect(calls.most).toBe(4);
    const { items } = useNotifications.getState();
    expect(items).toHaveLength(1);
    expect(items[0]?.kind).toBe("success");
  });

  it("names the repositories that failed", async () => {
    await fetchMany(records("/a", "/bad"));
    const { items } = useNotifications.getState();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "warning" });
    expect(items[0]?.detail).toContain("bad: ");
  });

  it("pulls only branches with an upstream", async () => {
    await pullMany(records("/a", "/local", "/loose"), "fastForwardOnly");
    expect(calls.pulled).toEqual(["/a"]);
    expect(useNotifications.getState().items[0]?.detail).toMatch(
      /local: .*\nloose: /,
    );
  });

  it("stops when the profile changes", async () => {
    const all = fetchMany(records("/a", "/b", "/c", "/d", "/e", "/f"));
    useProfiles.setState({ active: 2 });
    await all;
    expect(calls.fetched).toHaveLength(4);
  });
});
