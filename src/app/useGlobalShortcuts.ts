import { useEffect } from "react";

import { allCommands, isEnabled } from "./commands";
import { matchesShortcut } from "./shortcuts";

/** Runs the command bound to a pressed shortcut, anywhere in the window. */
export function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Plain keys belong to text fields, except function keys such as F5.
      if (!event.ctrlKey && !event.altKey && !/^F\d{1,2}$/.test(event.code)) return;
      // Ctrl+F belongs to the application even inside text fields; other Ctrl keys too.
      const command = allCommands().find((c) =>
        [c.shortcut, ...(c.alternatives ?? [])].some((s) => s !== undefined && matchesShortcut(event, s)),
      );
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
