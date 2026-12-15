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

/**
 * The shortcut string for a key press, or `null` when it cannot be a shortcut:
 * a lone modifier, or a plain key without Ctrl or Alt (those belong to text
 * fields), except function keys.
 */
export function shortcutOf(event: KeyEventLike): string | null {
  if (/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(event.code)) return null;
  if (event.metaKey) return null;
  const key = keyName(event.code);
  const functionKey = /^F\d{1,2}$/.test(key);
  if (!event.ctrlKey && !event.altKey && !functionKey) return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.shiftKey) parts.push("Shift");
  if (event.altKey) parts.push("Alt");
  parts.push(key);
  return parts.join("+");
}
