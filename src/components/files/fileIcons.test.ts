import {
  fileExtensions,
  fileNames,
  light,
} from "material-icon-theme/dist/material-icons.json";
import { describe, expect, it } from "vitest";

import { fileIconName, fileIconUrl } from "./fileIcons";

describe("icons of files", () => {
  it("go by the name, then by the longest extension", () => {
    expect(fileIconName("web/a/SectorKML.php")).toBe("php");
    expect(fileIconName("a/views-view--map.html.twig")).toBe("twig");
    expect(fileIconName("a/shop.info.yml")).toBe("yaml");
    expect(fileIconName("a/shop.module")).toBe("php");
    expect(fileIconName("SRC/MAIN.RS")).toBe("rust");
    expect(fileIconName("a/x.d.ts")).toBe("typescript-def");
    expect(fileIconName("docs/README.md")).toBe("readme");
    expect(fileIconName(".gitignore")).toBe("git");
    expect(fileIconName("a/nested/")).toBe("git");
    expect(fileIconName("a/Caddyfile")).toBe("caddy");
    expect(fileIconName("a/.github/FUNDING.yml")).toBe("github-sponsors");
    expect(fileIconName("a/shop.inc")).toBe("php");
    expect(fileIconName("a/x.toml")).toBe("toml");
    expect(fileIconName("a/x.toml", true)).toBe("toml_light");
  });

  it("have a default for unknown files", () => {
    for (const path of ["a/unknown.qqq", "noextension", "constructor", "x.constructor", "a.", ""])
      expect(fileIconName(path)).toBe("file");
  });

  it("all have a picture", () => {
    const icons = new Set([
      "file",
      ...["module", "info", "neon", "kml", "map"].map((e) => fileIconName(`x.${e}`)),
      ...[fileExtensions, fileNames, light.fileExtensions, light.fileNames].flatMap(
        (table) => Object.values(table),
      ),
    ]);
    expect([...icons].filter((icon) => !fileIconUrl(icon))).toEqual([]);
  });
});
