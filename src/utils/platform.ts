/** Whether the application runs on macOS; everything else is Linux. */
export const isMac =
  typeof navigator !== "undefined" && /Macintosh/.test(navigator.userAgent);

/** Whether the key that chooses or confirms more is held: Cmd on macOS, else Ctrl. */
export function primaryKey(event: {
  ctrlKey: boolean;
  metaKey: boolean;
}): boolean {
  return isMac ? event.metaKey : event.ctrlKey;
}

/** For texts that differ by system: their macOS variant ends in `_macos`. */
export const systemText = { context: isMac ? "macos" : undefined };
