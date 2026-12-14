import { describe, expect, it } from "vitest";

import { type KeyEventLike, matchesShortcut } from "./shortcuts";

const press = (
  code: string,
  mods: Partial<KeyEventLike> = {},
): KeyEventLike => ({
  code,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe("matchesShortcut", () => {
  it("matches by physical key, whatever the layout produces", () => {
    // On a Russian layout the P key types "з"; the code is still KeyP.
    expect(matchesShortcut(press("KeyP", { ctrlKey: true }), "Ctrl+P")).toBe(
      true,
    );
  });

  it("requires exactly the listed modifiers", () => {
    expect(matchesShortcut(press("KeyP"), "Ctrl+P")).toBe(false);
    expect(
      matchesShortcut(
        press("KeyP", { ctrlKey: true, shiftKey: true }),
        "Ctrl+P",
      ),
    ).toBe(false);
    expect(
      matchesShortcut(
        press("KeyB", { ctrlKey: true, altKey: true }),
        "Ctrl+Alt+B",
      ),
    ).toBe(true);
    expect(
      matchesShortcut(press("KeyB", { ctrlKey: true }), "Ctrl+Alt+B"),
    ).toBe(false);
    expect(
      matchesShortcut(
        press("KeyP", { ctrlKey: true, metaKey: true }),
        "Ctrl+P",
      ),
    ).toBe(false);
  });

  it("handles named keys, digits and punctuation", () => {
    expect(matchesShortcut(press("Tab", { ctrlKey: true }), "Ctrl+Tab")).toBe(
      true,
    );
    expect(
      matchesShortcut(
        press("Tab", { ctrlKey: true, shiftKey: true }),
        "Ctrl+Shift+Tab",
      ),
    ).toBe(true);
    expect(matchesShortcut(press("Comma", { ctrlKey: true }), "Ctrl+,")).toBe(
      true,
    );
    expect(matchesShortcut(press("Digit1", { ctrlKey: true }), "Ctrl+1")).toBe(
      true,
    );
    expect(matchesShortcut(press("KeyW", { ctrlKey: true }), "Ctrl+Tab")).toBe(
      false,
    );
    expect(matchesShortcut(press("F5"), "F5")).toBe(true);
    expect(matchesShortcut(press("Equal", { ctrlKey: true }), "Ctrl+=")).toBe(
      true,
    );
    expect(matchesShortcut(press("Minus", { ctrlKey: true }), "Ctrl+-")).toBe(
      true,
    );
    expect(matchesShortcut(press("Digit0", { ctrlKey: true }), "Ctrl+0")).toBe(
      true,
    );
    expect(
      matchesShortcut(press("NumpadAdd", { ctrlKey: true }), "Ctrl+NumpadAdd"),
    ).toBe(true);
    expect(matchesShortcut(press("F5", { ctrlKey: true }), "F5")).toBe(false);
  });
});
