/**
 * Writing with the user's own agent (AIW-1..6): the backend gathers the
 * changes and runs the agent command from the settings; the application
 * talks to no AI service itself.
 */
import i18n from "../i18n";
import { ipc, toAppError } from "../services/ipc";
import { useNotifications } from "../stores/notifications";
import { useSettings } from "../stores/settings";
import type { WritingKindId } from "../stores/settingsModel";
import type { WriteTask } from "../types/generated/WriteTask";
import type { Written } from "../types/generated/Written";

const KIND: Record<WriteTask["kind"], WritingKindId> = {
  commit: "commit",
  mergeRequest: "mergeRequest",
  explain: "explain",
  resolve: "resolve",
};

export function agentWrite(path: string, task: WriteTask): Promise<Written> {
  const writing = useSettings.getState().writing;
  const kind = writing[KIND[task.kind]];
  return ipc.agentWrite(path, {
    task,
    command: kind.command.trim() || writing.command,
    global: writing.global,
    instructions: kind.instructions,
    maxFileLines: writing.maxFileLines,
  });
}

/** Shows why the agent could not write: its own message and output. */
export function reportWritingError(thrown: unknown) {
  const error = toAppError(thrown);
  useNotifications.getState().push({
    kind: "error",
    text: `${i18n.t("writing.failed")} ${error.message}`,
    detail: error.detail,
  });
}
