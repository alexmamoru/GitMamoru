import { describe, expect, it } from "vitest";

import { dashboardSections, isCollapsed, matches } from "./dashboardSections";

const record = (
  id: number,
  name: string,
  more: { lastOpenedAt?: number; favorite?: boolean; groupId?: number } = {},
) => ({
  id,
  name,
  path: `/work/${name}`,
  lastOpenedAt: null,
  favorite: false,
  groupId: null,
  ...more,
});

describe("dashboardSections", () => {
  const records = [
    record(1, "site10", { lastOpenedAt: 5, groupId: 3 }),
    record(2, "site9", { lastOpenedAt: 9, favorite: true }),
    record(3, "api"),
  ];
  const sections = dashboardSections(
    records,
    [{ id: 3, name: "Shop" }],
    new Set(["/work/site10", "/elsewhere"]),
  );
  const names = (key: string) =>
    sections.find((s) => s.key === key)?.records.map((r) => r.name);

  it("lists a repository in each section it belongs to", () => {
    expect(sections.map((s) => s.key)).toEqual([
      "open",
      "favorites",
      "group-3",
      "recent",
      "all",
    ]);
    expect(names("open")).toEqual(["site10"]);
    expect(names("favorites")).toEqual(["site9"]);
    expect(names("group-3")).toEqual(["site10"]);
  });

  it("sorts by name with numbers in order, recent ones by time", () => {
    expect(names("all")).toEqual(["api", "site9", "site10"]);
    expect(names("recent")).toEqual(["site9", "site10"]);
  });

  it("folds only the full list until the user chooses", () => {
    expect(isCollapsed({ key: "all", kind: "all" }, {})).toBe(true);
    expect(isCollapsed({ key: "recent", kind: "recent" }, {})).toBe(false);
    expect(isCollapsed({ key: "all", kind: "all" }, { all: false })).toBe(
      false,
    );
  });

  it("searches name, path and owner", () => {
    const [first] = records;
    expect(first && matches(first, "web/shop", " SHOP ")).toBe(true);
    expect(first && matches(first, "web/shop", "shop/site10")).toBe(true);
    expect(first && matches(first, null, "shop")).toBe(false);
    expect(first && matches(first, null, "work/site")).toBe(true);
  });
});
