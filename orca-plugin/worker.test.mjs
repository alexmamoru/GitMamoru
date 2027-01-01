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
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { gitFolder, hideFiles, repositoriesIn } from "./folder.mjs";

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
