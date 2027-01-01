import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TaskSnapshot } from "../types/generated/TaskSnapshot";
import { useNotifications } from "../stores/notifications";
import {
  handleSyncTask,
  pullMessage,
  splitRemoteBranch,
  start,
  syncRunning,
} from "./syncActions";

const remote = (name: string) => ({ name, fetchUrl: null, pushUrl: null });

describe("splitRemoteBranch", () => {
  it("prefers the longest remote name", () => {
    const remotes = [remote("origin"), remote("origin/mirror")];
    expect(splitRemoteBranch("origin/mirror/main", remotes)).toEqual({
      remote: "origin/mirror",
      branch: "main",
    });
    expect(splitRemoteBranch("origin/feature/x", remotes)).toEqual({
      remote: "origin",
      branch: "feature/x",
    });
    expect(splitRemoteBranch("upstream/main", remotes)).toBeNull();
  });
});

describe("syncRunning", () => {
  const task = (
    id: number,
    kind: TaskSnapshot["kind"],
    target: string,
  ): TaskSnapshot => ({
    id,
    kind,
    target,
    state: "running",
    progress: null,
    error: null,
    cancelling: false,
  });
  it("only counts remote tasks of the repository", () => {
    const running = {
      1: task(1, "clone", "/r"),
      2: task(2, "fetch", "/other"),
    };
    expect(syncRunning(running, "/r")).toBe(false);
    expect(syncRunning({ ...running, 3: task(3, "push", "/r") }, "/r")).toBe(
      true,
    );
  });
});

describe("pullMessage", () => {
  const start = { branch: "prod", upstream: "origin/prod", oid: "7a2a15e0000" };
  it("names the branch and upstream", () => {
    expect(pullMessage(start, "7a2a15e0000", "repo")).toContain("prod");
    expect(pullMessage(start, "7a2a15e0000", "repo")).toContain("origin/prod");
    expect(pullMessage(start, "1234567ffff", "repo")).toContain(
      "7a2a15e → 1234567",
    );
  });
});

describe("messages of a remote task", () => {
  const tag = { success: "Tag pushed", failure: "Tag not pushed" };
  const ended: TaskSnapshot = {
    id: 7,
    kind: "push",
    target: "/repo",
    state: "succeeded",
    progress: null,
    error: null,
    cancelling: false,
  };
  const shown = () =>
    useNotifications.getState().items.map((item) => item.text);

  beforeEach(() => {
    useNotifications.setState({ items: [] });
  });

  it("are its own even when it ends before its id arrives", async () => {
    await start(
      "/repo",
      () => {
        handleSyncTask(ended);
        return Promise.resolve(7);
      },
      tag,
    );
    expect(shown()).toEqual(["Tag pushed"]);
  });

  it("stay when another task is refused meanwhile", async () => {
    await start("/repo", () => Promise.resolve(7), tag);
    await start("/repo", vi.fn().mockRejectedValue(new Error("busy")));
    useNotifications.setState({ items: [] });
    handleSyncTask(ended);
    expect(shown()).toEqual(["Tag pushed"]);
  });
});
