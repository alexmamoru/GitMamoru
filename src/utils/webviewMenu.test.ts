import { describe, expect, it } from "vitest";

import { keepsWebviewMenu } from "./webviewMenu";

const target = (editable: boolean) => ({
  closest: () => (editable ? ({} as Element) : null),
});
const selection = (isCollapsed: boolean, contains: boolean) => ({
  isCollapsed,
  containsNode: () => contains,
});

describe("keepsWebviewMenu", () => {
  it("hides the menu on ordinary parts of the window", () => {
    expect(keepsWebviewMenu(target(false), null)).toBe(false);
    expect(keepsWebviewMenu(target(false), selection(true, true))).toBe(false);
  });

  it("keeps it where text is edited", () => {
    expect(keepsWebviewMenu(target(true), null)).toBe(true);
  });

  it("keeps it on selected text only", () => {
    expect(keepsWebviewMenu(target(false), selection(false, true))).toBe(true);
    expect(keepsWebviewMenu(target(false), selection(false, false))).toBe(
      false,
    );
  });
});
