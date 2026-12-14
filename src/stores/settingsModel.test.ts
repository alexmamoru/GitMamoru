import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, PANEL_LIMITS, clamp, decodeSettings } from "./settingsModel";

describe("decodeSettings", () => {
  it("returns defaults for an empty store", () => {
    expect(decodeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("reads stored values", () => {
    expect(
      decodeSettings({
        theme: '"light"',
        language: '"ru"',
        "layout.left_width": "300",
        "layout.right_width": "400",
        "layout.left_visible": "false",
        "layout.right_visible": "true",
        "repositories.default_directory": '"/home/me/src"',
        "graph.density": '"compact"',
        "graph.show_author": "false",
        "graph.show_date": "true",
        "graph.show_sha": "false",
      }),
    ).toEqual({
      theme: "light",
      language: "ru",
      leftWidth: 300,
      rightWidth: 400,
      leftVisible: false,
      rightVisible: true,
      defaultDirectory: "/home/me/src",
      graphDensity: "compact",
      graphShowAuthor: false,
      graphShowDate: true,
      graphShowSha: false,
    });
  });

  it("ignores values of the wrong type or shape, key by key", () => {
    const settings = decodeSettings({
      theme: '"neon"',
      language: "42",
      "layout.left_width": '"wide"',
      "layout.left_visible": '"yes"',
      "layout.right_width": "not json",
      "repositories.default_directory": '"relative/dir"',
    });
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it("clamps panel widths to their limits", () => {
    const settings = decodeSettings({ "layout.left_width": "5", "layout.right_width": "99999" });
    expect(settings.leftWidth).toBe(PANEL_LIMITS.left.min);
    expect(settings.rightWidth).toBe(PANEL_LIMITS.right.max);
  });
});

describe("clamp", () => {
  it("rounds and bounds", () => {
    expect(clamp(200.6, { min: 100, max: 300 })).toBe(201);
    expect(clamp(-1, { min: 100, max: 300 })).toBe(100);
    expect(clamp(1e9, { min: 100, max: 300 })).toBe(300);
  });
});
