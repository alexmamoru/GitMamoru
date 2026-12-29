import { describe, expect, it } from "vitest";

import { buildFileTree, treeOrder } from "./fileTree";

const files = (...paths: string[]) => paths.map((path) => ({ path }));

describe("buildFileTree", () => {
  it("puts folders before files and joins single-folder chains", () => {
    const tree = buildFileTree(
      files(
        "README.md",
        "src/app/a.ts",
        "src/app/b.ts",
        ".ddev/web/Dockerfile",
      ),
    );
    expect(tree.map((n) => n.name)).toEqual([
      ".ddev/web",
      "src/app",
      "README.md",
    ]);
    const app = tree[1];
    expect(app?.kind === "folder" && app.path).toBe("src/app");
    expect(app?.kind === "folder" && app.files.map((f) => f.path)).toEqual([
      "src/app/a.ts",
      "src/app/b.ts",
    ]);
  });

  it("keeps a folder that has both files and subfolders", () => {
    const tree = buildFileTree(files("src/x.ts", "src/lib/y.ts"));
    expect(tree).toHaveLength(1);
    const src = tree[0];
    expect(src?.kind === "folder" && src.children.map((n) => n.name)).toEqual([
      "lib",
      "x.ts",
    ]);
  });

  it("names a repository inside this one", () => {
    const [folder] = buildFileTree(files("dp/nested/", "dp/a.patch"));
    expect(folder?.kind === "folder" && folder.children.map((n) => n.name)).toEqual(
      ["a.patch", "nested/"],
    );
  });

  it("orders files naturally", () => {
    expect(
      treeOrder(files("b.ts", "a10.ts", "a2.ts", "z/c.ts")).map((f) => f.path),
    ).toEqual(["z/c.ts", "a2.ts", "a10.ts", "b.ts"]);
  });
});
