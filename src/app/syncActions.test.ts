import { describe, expect, it } from "vitest";

import type { TaskSnapshot } from "../types/generated/TaskSnapshot";
import { pullMessage, splitRemoteBranch, syncRunning } from "./syncActions";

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
