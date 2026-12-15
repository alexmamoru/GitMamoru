/**
 * Embedded terminals (TERM-1..3), one per repository tab. Each keeps its
 * xterm.js instance and its element while the tab is in the background or the
 * panel is hidden, so the shell and its scrollback survive switching tabs.
 */
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

import { events, ipc } from "../../services/ipc";

export interface TerminalSession {
  term: Terminal;
  fit: FitAddon;
  element: HTMLDivElement;
  /** Backend id; `null` until started, or after the shell ended. */
  id: number | null;
  /** Exit code of the shell that ended, shown with a restart offer. */
  exited: number | null | undefined;
  listeners: Set<() => void>;
}

const sessions = new Map<string, TerminalSession>();
const byId = new Map<number, TerminalSession>();

function cssColour(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

function theme() {
  return {
    background: cssColour("--gm-canvas", "#131419"),
    foreground: cssColour("--gm-text", "#e3e6ec"),
    cursor: cssColour("--gm-accent", "#7c9cff"),
    selectionBackground: cssColour("--gm-selection", "#1f3552"),
  };
}

function decode(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let listening = false;
function listenOnce() {
  if (listening) return;
  listening = true;
  void events.onTerminalOutput(({ id, data }) => {
    byId.get(id)?.term.write(decode(data));
  });
  void events.onTerminalExit(({ id, code }) => {
    const session = byId.get(id);
    if (!session) return;
    byId.delete(id);
    session.id = null;
    session.exited = code;
    for (const listener of session.listeners) listener();
  });
}

/** The terminal of a repository, created on first use. */
export function terminalFor(path: string): TerminalSession {
  listenOnce();
  const existing = sessions.get(path);
  if (existing) return existing;
  const element = document.createElement("div");
  element.className = "h-full w-full";
  const term = new Terminal({
    cursorBlink: true,
    fontFamily:
      '"JetBrains Mono", "Fira Code", "DejaVu Sans Mono", "Liberation Mono", monospace',
    fontSize: 13,
    scrollback: 5000,
    theme: theme(),
    allowProposedApi: false,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const session: TerminalSession = {
    term,
    fit,
    element,
    id: null,
    exited: undefined,
    listeners: new Set(),
  };
  term.onData((data) => {
    if (session.id !== null) void ipc.terminalWrite(session.id, data);
  });
  term.onResize(({ cols, rows }) => {
    if (session.id !== null) void ipc.terminalResize(session.id, cols, rows);
  });
  // Ctrl+Shift+C / Ctrl+Shift+V copy and paste, as in desktop terminals.
  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== "keydown" || !event.ctrlKey || !event.shiftKey)
      return true;
    if (event.code === "KeyC") {
      const selection = term.getSelection();
      if (selection) void navigator.clipboard.writeText(selection);
      return false;
    }
    if (event.code === "KeyV") {
      void navigator.clipboard.readText().then((text) => {
        term.paste(text);
      });
      return false;
    }
    return true;
  });
  sessions.set(path, session);
  return session;
}

/** Starts the shell once the terminal has a size. */
export async function startShell(path: string, session: TerminalSession) {
  if (session.id !== null) return;
  session.exited = undefined;
  session.term.reset();
  const id = await ipc.terminalOpen(
    path,
    Math.max(session.term.cols, 2),
    Math.max(session.term.rows, 2),
  );
  session.id = id;
  byId.set(id, session);
  for (const listener of session.listeners) listener();
}

/** Ends the shell and forgets the terminal, with its repository tab. */
export function disposeTerminal(path: string) {
  const session = sessions.get(path);
  if (!session) return;
  sessions.delete(path);
  if (session.id !== null) {
    byId.delete(session.id);
    void ipc.terminalClose(session.id);
  }
  session.term.dispose();
  session.element.remove();
}

/** Follows a theme change. */
export function refreshTerminalThemes() {
  for (const session of sessions.values()) session.term.options.theme = theme();
}
