import { useEffect } from "react";

import { allCommands, isEnabled } from "./commands";
import { matchesShortcut } from "./shortcuts";

/** Runs the command bound to a pressed shortcut, anywhere in the window. */
export function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.altKey) return;
      const command = allCommands().find((c) => c.shortcut && matchesShortcut(event, c.shortcut));
      if (!command) return;
      // The shortcut belongs to the application even when the command cannot
      // run now, so the webview's own binding (e.g. print) never fires.
      event.preventDefault();
      if (isEnabled(command)) command.run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
