/**
 * Embedded terminals (TERM-1..3), one per repository tab. Each keeps its
 * xterm.js instance and its element while the tab is in the background or the
 * panel is hidden, so the shell and its scrollback survive switching tabs.
 */
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

import { events, ipc } from "../../services/ipc";

/** An agent started in a terminal (AGENT-3). */
export interface AgentLaunch {
  command: string;
  /** Claude Code: report its state through hooks (AGENT-4). */
  hooks: boolean;
}

export interface TerminalSession {
  /** The folder the shell starts in. */
  cwd: string;
  /** The agent the shell starts with, if any. */
  agent: AgentLaunch | null;
  term: Terminal;
  fit: FitAddon;
  element: HTMLDivElement;
  /** Backend id; `null` until started, or after the shell ended. */
  id: number | null;
  /** Exit code of the shell that ended, shown with a restart offer. */
  exited: number | null | undefined;
  listeners: Set<() => void>;
}

/** By profile and key: the same repository has its own terminal in each profile. */
const sessions = new Map<string, TerminalSession>();

let scope = "";
const scoped = (key: string) => `${scope}\n${key}`;

/** Terminals are looked up in this profile from now on; the others keep running. */
export function setTerminalScope(profile: string) {
  scope = profile;
}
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

/**
 * The terminal named `key`, created on first use: a repository tab's own
 * terminal uses the repository path, an agent session `agent:<worktree>`.
 */
export function terminalFor(
  key: string,
  cwd: string = key,
  agent: AgentLaunch | null = null,
): TerminalSession {
  listenOnce();
  const existing = sessions.get(scoped(key));
  if (existing) return existing;
  const element = document.createElement("div");
  element.className = "h-full w-full";
  const term = new Terminal({
    cursorBlink: true,
    fontFamily:
      '"JetBrains Mono", "Fira Code", "DejaVu Sans Mono", "Liberation Mono", Menlo, monospace',
    fontSize: 13,
    scrollback: 5000,
    theme: theme(),
    allowProposedApi: false,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const session: TerminalSession = {
    cwd,
    agent,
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
  sessions.set(scoped(key), session);
  return session;
}

/** The terminal named `key`, if it exists. */
export function existingTerminal(key: string): TerminalSession | undefined {
  return sessions.get(scoped(key));
}

/** Starts the shell (and its agent) once the terminal has a size. */
export async function startShell(session: TerminalSession) {
  if (session.id !== null) return;
  session.exited = undefined;
  session.term.reset();
  const id = await ipc.terminalOpen(
    session.cwd,
    Math.max(session.term.cols, 2),
    Math.max(session.term.rows, 2),
    session.agent,
  );
  session.id = id;
  byId.set(id, session);
  for (const listener of session.listeners) listener();
}

/** Ends the running shell but keeps the terminal and its scrollback. */
export function stopShell(session: TerminalSession) {
  if (session.id === null) return;
  void ipc.terminalClose(session.id);
}

/** Ends the shell and forgets the terminal, with its tab or agent session. */
export function disposeTerminal(key: string) {
  dispose(scoped(key));
}

/** Shells running in repository terminals of any profile, agents left out. */
export function runningShells(): number {
  return [...sessions].filter(
    ([key, session]) => session.id !== null && !key.includes("\nagent:"),
  ).length;
}

/** Ends every terminal of a profile, when it is deleted. */
export function disposeTerminals(profile: string) {
  for (const key of [...sessions.keys()])
    if (key.startsWith(`${profile}\n`)) dispose(key);
}

function dispose(key: string) {
  const session = sessions.get(key);
  if (!session) return;
  sessions.delete(key);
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
