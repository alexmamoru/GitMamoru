import { describe, expect, it, vi } from "vitest";

vi.mock(import("../services/ipc"), async (original) => ({
  ...(await original()),
  ipc: {
    ...(await original()).ipc,
    settingsSet: vi.fn(() => Promise.resolve()),
  },
}));

import en from "../i18n/locales/en.json";
import { allCommands, filterCommands } from "./commands";

const lookup = (key: string): unknown =>
  key
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      en,
    );

describe("command list", () => {
  const commands = allCommands();

  it("has unique ids", () => {
    const ids = commands.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has unique shortcuts", () => {
    const shortcuts = commands.flatMap((c) => [
      ...(c.shortcut ? [c.shortcut] : []),
      ...(c.alternatives ?? []),
    ]);
    expect(new Set(shortcuts).size).toBe(shortcuts.length);
  });

  it("has a translated title for every command", () => {
    for (const command of commands)
      expect(typeof lookup(command.titleKey), command.id).toBe("string");
  });
});

describe("filterCommands", () => {
  const items = [
    { title: "Open settings" },
    { title: "Close tab" },
    { title: "Открыть настройки" },
  ];

  it("returns everything for an empty query", () => {
    expect(filterCommands(items, "  ")).toEqual(items);
  });

  it("matches all words, case-insensitively, in any order", () => {
    expect(filterCommands(items, "SETT open")).toEqual([items[0]]);
    expect(filterCommands(items, "open tab")).toEqual([]);
  });

  it("matches non-Latin text", () => {
    expect(filterCommands(items, "настр")).toEqual([items[2]]);
  });
});
