/**
 * Agent sessions in worktrees (AGENT-1..6). Each runs the user's own agent
 * program in a terminal in the worktree folder; Claude Code reports its state
 * through hooks, read here once a second.
 */
import { create } from "zustand";

import {
  disposeTerminal,
  existingTerminal,
  stopShell,
  terminalFor,
} from "../features/terminal/terminals";
import { ipc } from "../services/ipc";
import { type AgentCommand, agentHasHooks } from "./settingsModel";
import { useTabs } from "./tabs";

/** What a session is doing, as shown on its card (AGENT-4). */
export type AgentState =
  | "starting"
  | "waiting"
  | "thinking"
  | "done"
  | "running"
  | "ended";

export interface AgentSession {
  worktree: string;
  name: string;
  hooks: boolean;
  state: AgentState;
}

interface AgentsStore {
  /** By worktree folder. */
  sessions: Record<string, AgentSession | undefined>;
  /** The worktree whose session a repository tab shows in its centre. */
  shown: Record<string, string | undefined>;
  start: (repo: string, worktree: string, agent: AgentCommand) => void;
  /** Ends the agent's shell; the scrollback stays until the session is closed. */
  stop: (worktree: string) => void;
  /** Ends and forgets the session. */
  close: (worktree: string) => void;
  show: (repo: string, worktree: string) => void;
  hide: (repo: string) => void;
  setState: (worktree: string, state: AgentState) => void;
}

export const agentKey = (worktree: string) => `agent:${worktree}`;

const setCentre = (repo: string, centre: "agent" | "graph") => {
  const tab = useTabs.getState().tabs.find((t) => t.path === repo);
  if (tab) useTabs.getState().setCentre(tab.id, centre);
};

export const useAgents = create<AgentsStore>((set, get) => ({
  sessions: {},
  shown: {},
  start: (repo, worktree, agent) => {
    const hooks = agentHasHooks(agent.command);
    // A new session replaces an ended one in the same worktree.
    disposeTerminal(agentKey(worktree));
    terminalFor(agentKey(worktree), worktree, {
      command: agent.command,
      hooks,
    });
    set((state) => ({
      sessions: {
        ...state.sessions,
        [worktree]: {
          worktree,
          name: agent.name,
          hooks,
          state: hooks ? "starting" : "running",
        },
      },
    }));
    get().show(repo, worktree);
    ensurePolling();
  },
  stop: (worktree) => {
    const session = existingTerminal(agentKey(worktree));
    if (session) stopShell(session);
  },
  close: (worktree) => {
    disposeTerminal(agentKey(worktree));
    set((state) => ({
      sessions: Object.fromEntries(
        Object.entries(state.sessions).filter(([key]) => key !== worktree),
      ),
      shown: Object.fromEntries(
        Object.entries(state.shown).filter(([, w]) => w !== worktree),
      ),
    }));
  },
  show: (repo, worktree) => {
    set((state) => ({ shown: { ...state.shown, [repo]: worktree } }));
    setCentre(repo, "agent");
  },
  hide: (repo) => {
    set((state) => ({ shown: { ...state.shown, [repo]: undefined } }));
    setCentre(repo, "graph");
  },
  setState: (worktree, next) => {
    const session = get().sessions[worktree];
    if (!session || session.state === next) return;
    set((state) => ({
      sessions: { ...state.sessions, [worktree]: { ...session, state: next } },
    }));
  },
}));

const STATES = new Set<AgentState>([
  "starting",
  "waiting",
  "thinking",
  "done",
  "ended",
]);

let polling: ReturnType<typeof setInterval> | null = null;

/** Reads the state of running sessions once a second while there are any. */
function ensurePolling() {
  if (polling) return;
  polling = setInterval(() => {
    const { sessions, setState } = useAgents.getState();
    const list = Object.values(sessions).filter(
      (s): s is AgentSession => s !== undefined,
    );
    if (list.length === 0 && polling) {
      clearInterval(polling);
      polling = null;
      return;
    }
    for (const session of list) {
      const terminal = existingTerminal(agentKey(session.worktree));
      if (!terminal || terminal.exited !== undefined) {
        setState(session.worktree, "ended");
        continue;
      }
      if (!session.hooks || terminal.id === null) continue;
      void ipc.terminalAgentStatus(terminal.id).then(
        (value) => {
          if (value && STATES.has(value as AgentState))
            setState(session.worktree, value as AgentState);
        },
        () => undefined,
      );
    }
  }, 1000);
}

/** Follows the sessions again after they were put back in the store. */
export function resumeAgents() {
  if (Object.keys(useAgents.getState().sessions).length > 0) ensurePolling();
}

/** Sessions still running in the given worktrees (AGENT-6). */
export function runningSessions(worktrees: string[]): AgentSession[] {
  const { sessions } = useAgents.getState();
  return worktrees
    .map((w) => sessions[w])
    .filter(
      (s): s is AgentSession =>
        s !== undefined &&
        existingTerminal(agentKey(s.worktree))?.exited === undefined,
    );
}
