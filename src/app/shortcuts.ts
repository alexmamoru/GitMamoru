/**
 * Keyboard shortcuts are written as `Ctrl+Shift+P`. Matching uses the physical
 * key (`KeyboardEvent.code`), so shortcuts work the same on any keyboard
 * layout, including Cyrillic.
 */

export interface KeyEventLike {
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

const CODE_NAMES: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
};

/** Name of the pressed key as used in shortcut strings, e.g. `KeyP` -> `P`. */
function keyName(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return CODE_NAMES[code] ?? code;
}

export function matchesShortcut(
  event: KeyEventLike,
  shortcut: string,
): boolean {
  const parts = shortcut.split("+");
  const key = parts.pop();
  const has = (modifier: string) => parts.includes(modifier);
  return (
    keyName(event.code) === key &&
    event.ctrlKey === has("Ctrl") &&
    event.shiftKey === has("Shift") &&
    event.altKey === has("Alt") &&
    !event.metaKey
  );
}
