/** The terminal of an agent session in the centre of a tab (AGENT-5). */
import { Bot, Square, X } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { agentKey, useAgents } from "../../stores/agents";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import { TerminalHost, useSessionState } from "../terminal/TerminalHost";
import { terminalFor } from "../terminal/terminals";
import { AgentStateLabel } from "./AgentStateLabel";
import { folderName } from "../../utils/paths";

function SessionTerminal({ worktree }: { worktree: string }) {
  const session = useMemo(
    () => terminalFor(agentKey(worktree), worktree),
    [worktree],
  );
  useSessionState(session);
  return <TerminalHost session={session} />;
}

export function AgentView({ path, worktree }: { path: string; worktree: string }) {
  const { t } = useTranslation();
  const session = useAgents((state) => state.sessions[worktree]);
  const { hide, stop, start, close } = useAgents.getState();
  const agents = useSettings((state) => state.agents);
  const info = useRepoState((state) =>
    state.repos[path]?.worktrees?.find((w) => w.path === worktree),
  );
  const folder = folderName(worktree);
  const ended = session?.state === "ended";
  return (
    <div
      className="flex h-full flex-col"
      onKeyDown={(event) => {
        // Escape belongs to the agent inside the terminal; the button closes.
        event.stopPropagation();
      }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-surface px-2 py-1.5">
        <IconButton
          label={t("agents.backToGraph")}
          onClick={() => {
            hide(path);
          }}
        >
          <X size={15} />
        </IconButton>
        <Bot size={15} className="shrink-0 text-muted" />
        <span className="font-semibold">{session?.name ?? t("agents.title")}</span>
        <span className="min-w-0 truncate text-muted" title={worktree}>
          {info?.branch ?? t("worktrees.detachedShort")} · {folder}
        </span>
        {session ? <AgentStateLabel state={session.state} /> : null}
        <span className="ml-auto flex gap-1">
          {session && !ended ? (
            <Button
              className="h-6 border border-subtle"
              onClick={() => {
                stop(worktree);
              }}
            >
              <Square size={12} />
              {t("agents.stop")}
            </Button>
          ) : null}
          {(!session || ended) && agents[0] ? (
            <Button
              variant="primary"
              className="h-6"
              onClick={() => {
                if (agents[0]) start(path, worktree, agents[0]);
              }}
            >
              {t("agents.startNamed", { name: agents[0].name })}
            </Button>
          ) : null}
          {session && ended ? (
            <Button
              className="h-6 border border-subtle"
              onClick={() => {
                close(worktree);
                hide(path);
              }}
            >
              {t("agents.closeSession")}
            </Button>
          ) : null}
        </span>
      </div>
      {session ? (
        <SessionTerminal key={`${worktree}:${session.name}`} worktree={worktree} />
      ) : (
        <p className="p-6 text-muted">{t("agents.noSession")}</p>
      )}
    </div>
  );
}
