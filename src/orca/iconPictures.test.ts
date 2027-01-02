import { expect, it } from "vitest";

import { iconPicture as file } from "../components/files/iconPictures";
import { iconPicture } from "./iconPictures";

it("has the same icons as the application, as whole pictures", () => {
  for (const name of ["file", "git", "typescript", "toml_light", "php"]) {
    expect(file(name)).toBeTruthy();
    const [head, body = ""] = (iconPicture(name) ?? "").split(",");
    expect(head).toBe("data:image/svg+xml");
    expect(decodeURIComponent(body)).toMatch(/^<svg[^]*<\/svg>\s*$/);
  }
  expect(iconPicture("no-such-icon")).toBeUndefined();
});
