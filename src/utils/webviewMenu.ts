/**
 * The web view's own context menu (Back, Forward, Reload) means nothing in an
 * application, and Reload loses unsaved input. It stays where it is the way to
 * copy and paste: in text fields, on selected text and in the terminal.
 */

const KEEPS_MENU = [
  "textarea",
  "input:not([type=checkbox], [type=radio], [type=range], [type=color])",
  "[contenteditable]:not([contenteditable=false])",
  ".xterm",
].join(",");

type MenuTarget = Pick<Element, "closest">;
type TextSelection = Pick<Selection, "isCollapsed" | "containsNode">;

export function keepsWebviewMenu(
  target: MenuTarget,
  selection: TextSelection | null,
): boolean {
  if (target.closest(KEEPS_MENU)) return true;
  return (
    selection !== null &&
    !selection.isCollapsed &&
    selection.containsNode(target as unknown as Node, true)
  );
}

/** Hides that menu elsewhere. The application's own menus are not affected. */
export function hideWebviewMenu(): void {
  document.addEventListener("contextmenu", (event) => {
    const { target } = event;
    if (
      target instanceof Element &&
      keepsWebviewMenu(target, document.getSelection())
    )
      return;
    event.preventDefault();
  });
}
