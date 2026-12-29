import { describe, expect, it } from "vitest";

import { folderNameProblem, joinPath, repoNameFromUrl, splitPath } from "./paths";

describe("repoNameFromUrl", () => {
  it.each([
    ["https://gitlab.com/group/sub/project.git", "project"],
    ["https://gitlab.com/group/project", "project"],
    ["https://gitlab.com/group/project/", "project"],
    ["git@gitlab.com:group/project.git", "project"],
    ["ssh://git@host:2222/project.GIT", "project"],
    ["/srv/repos/local.git", "local"],
    ["file:///srv/repos/local", "local"],
    ["", ""],
  ])("%s -> %s", (url, name) => {
    expect(repoNameFromUrl(url)).toBe(name);
  });
});

describe("paths", () => {
  it("joins without doubling slashes", () => {
    expect(joinPath("/home/me/", "repo")).toBe("/home/me/repo");
    expect(joinPath("/home/me", "repo")).toBe("/home/me/repo");
  });

  it("rejects unusable folder names", () => {
    expect(folderNameProblem("repo")).toBeNull();
    expect(folderNameProblem(" ")).toBe("empty");
    expect(folderNameProblem("..")).toBe("invalid");
    expect(folderNameProblem("a/b")).toBe("invalid");
  });

  it("splits a path into directory and file name", () => {
    expect(splitPath("a/b/c.txt")).toEqual(["a/b/", "c.txt"]);
    expect(splitPath("c.txt")).toEqual(["", "c.txt"]);
    expect(splitPath("a/b/")).toEqual(["a/", "b/"]);
    expect(splitPath("b/")).toEqual(["", "b/"]);
  });
});
