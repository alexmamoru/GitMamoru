import { describe, expect, it } from "vitest";

import {
  type KeyEventLike,
  matchesShortcut,
  shortcutLabel,
  shortcutOf,
  shortcutText,
} from "./shortcuts";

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

describe("recording a shortcut", () => {
  const key = (code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike => ({
    code,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...mods,
  });

  it("turns key presses into shortcut strings that match them again", () => {
    const press = key("KeyK", { ctrlKey: true, shiftKey: true });
    expect(shortcutOf(press)).toBe("Ctrl+Shift+K");
    expect(matchesShortcut(press, "Ctrl+Shift+K")).toBe(true);
    expect(shortcutOf(key("F6"))).toBe("F6");
    expect(shortcutOf(key("Backquote", { ctrlKey: true }))).toBe("Ctrl+`");
  });

  it("refuses plain keys and lone modifiers", () => {
    expect(shortcutOf(key("KeyK"))).toBeNull();
    expect(shortcutOf(key("KeyK", { shiftKey: true }))).toBeNull();
    expect(shortcutOf(key("ControlLeft", { ctrlKey: true }))).toBeNull();
    expect(shortcutOf(key("KeyK", { metaKey: true, ctrlKey: true }))).toBeNull();
  });
});

describe("on macOS", () => {
  it("Cmd takes the place of Ctrl", () => {
    const cmd = press("KeyP", { metaKey: true });
    expect(matchesShortcut(cmd, "Ctrl+P", true)).toBe(true);
    expect(matchesShortcut(cmd, "Ctrl+P", false)).toBe(false);
    const control = press("KeyP", { ctrlKey: true });
    expect(matchesShortcut(control, "Ctrl+P", true)).toBe(false);
    expect(shortcutOf(cmd, true)).toBe("Ctrl+P");
    expect(shortcutOf(control, true)).toBeNull();
  });

  it("switching tabs and the terminal keep Control", () => {
    const tab = press("Tab", { ctrlKey: true, shiftKey: true });
    expect(matchesShortcut(tab, "Ctrl+Shift+Tab", true)).toBe(true);
    expect(shortcutOf(tab, true)).toBe("Ctrl+Shift+Tab");
    const other = press("Tab", { metaKey: true });
    expect(matchesShortcut(other, "Ctrl+Tab", true)).toBe(false);
  });

  it("shows the signs of its keys", () => {
    expect(shortcutLabel("Ctrl+Shift+Z", true)).toBe("⇧⌘Z");
    expect(shortcutLabel("Ctrl+Alt+B", true)).toBe("⌥⌘B");
    expect(shortcutLabel("Ctrl+Shift+Tab", true)).toBe("⌃⇧Tab");
    expect(shortcutLabel("F3", true)).toBe("F3");
    expect(shortcutLabel("Ctrl+F", false)).toBe("Ctrl+F");
    expect(shortcutText("Ctrl+S save · Ctrl+F search", true)).toBe(
      "⌘S save · ⌘F search",
    );
    expect(shortcutText("(Ctrl or Shift + click), Undo (Ctrl+Z)", true)).toBe(
      "(⌘ or Shift + click), Undo (⌘Z)",
    );
  });
});
