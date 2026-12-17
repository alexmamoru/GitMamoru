/**
 * Keyboard shortcuts are written as `Ctrl+Shift+P`. Matching uses the physical
 * key (`KeyboardEvent.code`), so shortcuts work the same on any keyboard
 * layout, including Cyrillic. On macOS `Ctrl` stands for Cmd, as programs do
 * there, except with the keys of `CONTROL_KEYS`.
 */
import { isMac } from "../utils/platform";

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

/** macOS itself uses Cmd with these, so they keep the Control key there. */
const CONTROL_KEYS = new Set(["Tab", "`"]);

/** Name of the pressed key as used in shortcut strings, e.g. `KeyP` -> `P`. */
function keyName(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return CODE_NAMES[code] ?? code;
}

/** The modifier a shortcut calls `Ctrl`, and the one it never uses. */
function modifiers(event: KeyEventLike, mac: boolean): [boolean, boolean] {
  return mac && !CONTROL_KEYS.has(keyName(event.code))
    ? [event.metaKey, event.ctrlKey]
    : [event.ctrlKey, event.metaKey];
}

export function matchesShortcut(
  event: KeyEventLike,
  shortcut: string,
  mac = isMac,
): boolean {
  const parts = shortcut.split("+");
  const key = parts.pop();
  const has = (modifier: string) => parts.includes(modifier);
  const [primary, other] = modifiers(event, mac);
  return (
    keyName(event.code) === key &&
    primary === has("Ctrl") &&
    !other &&
    event.shiftKey === has("Shift") &&
    event.altKey === has("Alt")
  );
}

/**
 * The shortcut string for a key press, or `null` when it cannot be a shortcut:
 * a lone modifier, or a plain key without Ctrl or Alt (those belong to text
 * fields), except function keys.
 */
export function shortcutOf(
  event: KeyEventLike,
  mac = isMac,
): string | null {
  if (/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(event.code)) return null;
  const [primary, other] = modifiers(event, mac);
  if (other) return null;
  const key = keyName(event.code);
  const functionKey = /^F\d{1,2}$/.test(key);
  if (!primary && !event.altKey && !functionKey) return null;
  const parts: string[] = [];
  if (primary) parts.push("Ctrl");
  if (event.shiftKey) parts.push("Shift");
  if (event.altKey) parts.push("Alt");
  parts.push(key);
  return parts.join("+");
}

/** A shortcut as the user knows it: `Ctrl+Shift+Z`, on macOS `⇧⌘Z`. */
export function shortcutLabel(shortcut: string, mac = isMac): string {
  if (!mac) return shortcut;
  const parts = shortcut.split("+");
  // `Ctrl++` would end in an empty part; such a key is written as its name.
  const key = parts.pop() ?? "";
  const has = (modifier: string) => parts.includes(modifier);
  const control = CONTROL_KEYS.has(key);
  return [
    has("Ctrl") && control ? "⌃" : "",
    has("Alt") ? "⌥" : "",
    has("Shift") ? "⇧" : "",
    has("Ctrl") && !control ? "⌘" : "",
    key,
  ].join("");
}

/** The same within a sentence: "Ctrl+S save" becomes "⌘S save". */
export function shortcutText(text: string, mac = isMac): string {
  if (!mac || !text.includes("Ctrl")) return text;
  return text
    .replace(/\bCtrl(?:\+(?:Shift|Alt))*\+[^\s)·.,]+/g, (found) =>
      shortcutLabel(found, true),
    )
    .replace(/\bCtrl\b/g, "⌘")
    .replace(/\bAlt\b/g, "⌥");
}
