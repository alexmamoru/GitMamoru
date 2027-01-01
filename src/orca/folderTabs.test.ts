import { describe, expect, it, vi } from "vitest";

import * as folder from "./folderTabs";
import * as panels from "./panels";

vi.mock("./host", () => ({ ask: vi.fn(), request: vi.fn() }));

const DAY = 24 * 3600;
const NOW = 1_800_000_000;
const repository = (rel: string, days: number) => ({
  path: `/work/${rel}`,
  rel,
  activity: NOW - days * DAY,
});

describe("repositories ticked at first", () => {
  it("are those of the last week, ten at most", () => {
    expect(
      folder.recentOnes(
        [repository("a", 0), repository("b", 6), repository("c", 8)],
        NOW,
      ),
    ).toEqual(["/work/a", "/work/b"]);
    const many = Array.from({ length: 30 }, (_, i) => repository(String(i), 1));
    expect(folder.recentOnes(many, NOW)).toHaveLength(10);
  });

  it("is the last used one when all are older", () => {
    expect(
      folder.recentOnes([repository("a", 40), repository("b", 90)], NOW),
    ).toEqual(["/work/a"]);
    expect(folder.recentOnes([], NOW)).toEqual([]);
  });
});

describe("the saved choice", () => {
  it("is read back, and empty when there is none", () => {
    expect(
      folder.parseSaved('{"open":["/work/a"],"active":"/work/a"}'),
    ).toEqual({
      open: ["/work/a"],
      active: "/work/a",
    });
    for (const text of [undefined, "{}", "nonsense", '{"open":1}'])
      expect(folder.parseSaved(text)).toEqual({ open: [], active: null });
  });
});

describe("which panel was moved", () => {
  const widths = { left: 281, right: 344 };

  it("follows from the width the tab lost or won", () => {
    const closed = { left: false, right: false };
    expect(panels.movedPanel(-281, closed, widths)).toBe("left");
    expect(panels.movedPanel(-343, closed, widths)).toBe("right");
    expect(panels.movedPanel(281, { left: true, right: false }, widths)).toBe(
      "left",
    );
  });

  it("is left open when it does not fit or both do", () => {
    const closed = { left: false, right: false };
    expect(panels.movedPanel(-500, closed, widths)).toBeNull();
    expect(panels.movedPanel(281, closed, widths)).toBeNull();
    expect(
      panels.movedPanel(-300, closed, { left: 300, right: 301 }),
    ).toBeNull();
    expect(panels.movedPanel(-300, closed, {})).toBeNull();
  });
});
