import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gitFolder, hideFiles, repositoriesIn } from "./folder.mjs";
import { SidePanels } from "./side-panels.mjs";

describe("repositories of a folder", () => {
  let root;
  const repository = (rel, seconds) => {
    mkdirSync(join(root, rel, ".git", "logs"), { recursive: true });
    const log = join(root, rel, ".git", "logs", "HEAD");
    writeFileSync(log, "");
    utimesSync(log, seconds, seconds);
  };
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "gitmamoru-folder-"));
  });
  afterEach(() => rmSync(root, { recursive: true }));

  it("are found three levels deep, the last used first", async () => {
    repository("old", 1000);
    repository("new", 3000);
    repository("tools/deep/helper", 2000);
    repository("new/inside", 9000);
    repository("a/b/c/too-deep", 9000);
    repository("node_modules/x", 9000);
    repository(".hidden/x", 9000);
    const found = await repositoriesIn(root);
    expect(found.map(({ rel, activity }) => [rel, activity])).toEqual([
      ["new", 3000],
      ["tools/deep/helper", 2000],
      ["old", 1000],
    ]);
    expect(await repositoriesIn(join(root, "a", "b", "c", "too-deep"))).toEqual(
      [],
    );
  });

  it("hide the plugin's files of a linked worktree once", async () => {
    const git = (...args) =>
      execFileSync("git", [
        "-c",
        "user.name=T",
        "-c",
        "user.email=t@t",
        ...args,
      ]);
    const main = join(root, "main");
    const linked = join(root, "linked");
    git("init", "-q", main);
    git("-C", main, "commit", "-q", "--allow-empty", "-m", "x");
    git("-C", main, "worktree", "add", "-q", linked);
    expect((await gitFolder(main)).own).toBe(true);
    expect((await gitFolder(linked)).own).toBe(false);
    expect(await gitFolder(root)).toBeNull();
    appendFileSync(join(main, ".git", "info", "exclude"), "last line");
    await hideFiles(linked);
    await hideFiles(linked);
    const lines = readFileSync(join(main, ".git", "info", "exclude"), "utf8");
    expect(lines.endsWith("last line\n/*.gitmamoru\n")).toBe(true);
    writeFileSync(join(linked, "untitled.gitmamoru"), "");
    expect(String(git("-C", linked, "status", "--porcelain"))).toBe("");
  });
});

describe("Orca's side panels", () => {
  let panels;
  let orca;
  beforeEach(() => {
    vi.useFakeTimers();
    orca = { left: true, right: false };
    panels = new SidePanels(
      async (action) => {
        const side = action.split(".")[1];
        orca[side] = !orca[side];
      },
      () => undefined,
      () => undefined,
    );
  });
  afterEach(() => {
    panels.stop();
    vi.useRealTimers();
  });
  /** What the page does when it comes: closes what is open. */
  const enter = async (client) => {
    const { open } = await panels.enter(client, null);
    for (const side of ["left", "right"]) {
      if (open[side] ?? orca[side]) await panels.toggle(side);
      panels.found(side, false, false);
    }
  };

  it("return as they were when the tab is left", async () => {
    await enter("a");
    expect(orca).toEqual({ left: false, right: false });
    await vi.advanceTimersByTimeAsync(800);
    expect(panels.beat("a", false)).toBe(true);
    await vi.advanceTimersByTimeAsync(800);
    expect(orca.left).toBe(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(orca).toEqual({ left: true, right: false });
    expect(panels.beat("a", false)).toBe(false);
  });

  it("are not toggled for what the user did meanwhile", async () => {
    await enter("a");
    // Opens both by hand; two pages may tell of it.
    orca = { left: true, right: true };
    for (const side of ["left", "right", "right"])
      panels.found(side, true, true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(orca).toEqual({ left: true, right: false });
  });

  it("stay closed from one GitMamoru tab to another, and while minimized", async () => {
    await enter("a");
    await vi.advanceTimersByTimeAsync(500);
    await enter("b");
    panels.beat("b", true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(orca.left).toBe(false);
    panels.beat("b", false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(orca.left).toBe(true);
  });
});
