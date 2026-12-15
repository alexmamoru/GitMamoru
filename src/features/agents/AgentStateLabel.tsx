import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { AgentState } from "../../stores/agents";

const COLOURS: Record<AgentState, string> = {
  starting: "text-muted",
  thinking: "text-accent",
  waiting: "text-warning",
  done: "text-success",
  running: "text-accent",
  ended: "text-muted",
};

/** "Thinking", "Waiting for input", "Done"… (AGENT-4). */
export function AgentStateLabel({ state }: { state: AgentState }) {
  const { t } = useTranslation();
  return (
    <span className={`flex items-center gap-1 text-xs ${COLOURS[state]}`}>
      {state === "thinking" || state === "starting" || state === "running" ? (
        <Loader2 size={12} className="animate-spin" />
      ) : null}
      {t(`agents.state.${state}`)}
    </span>
  );
}
