import { Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "../components/ui/IconButton";
import { ipc, toAppError } from "../services/ipc";
import { reportError } from "../stores/notifications";
import { useTasks } from "../stores/tasks";
import type { AppError } from "../types/generated/AppError";
import type { AppInfo } from "../types/generated/AppInfo";
import type { TaskSnapshot } from "../types/generated/TaskSnapshot";
import { errorReason } from "../i18n/errorText";

type Backend =
  | { state: "loading" }
  | { state: "ready"; info: AppInfo }
  | { state: "failed"; error: AppError };

function TaskItem({ task }: { task: TaskSnapshot }) {
  const { t } = useTranslation();
  const name = task.target.split("/").pop() ?? task.target;
  const percent = task.progress?.percent ?? null;
  const cancel = () => {
    ipc.taskCancel(task.id).catch((error: unknown) => {
      reportError(toAppError(error));
    });
  };
  return (
    <div
      className="flex min-w-0 items-center gap-2"
      role="status"
      title={task.target}
    >
      <Loader2 size={13} className="shrink-0 animate-spin text-accent" />
      <span className="truncate">{t(`tasks.${task.kind}`, { name })}</span>
      {task.cancelling ? (
        <span className="text-muted">{t("tasks.cancelling")}</span>
      ) : task.progress ? (
        <span className="truncate text-muted">
          {task.progress.phase}
          {percent !== null ? ` ${String(percent)}%` : ""}
        </span>
      ) : null}
      {percent !== null ? (
        <span
          className="h-1.5 w-24 shrink-0 overflow-hidden rounded bg-raised"
          aria-hidden
        >
          <span
            className="block h-full bg-accent"
            style={{ width: `${String(percent)}%` }}
          />
        </span>
      ) : null}
      <IconButton
        label={t("tasks.cancel")}
        className="size-5"
        disabled={task.cancelling}
        onClick={cancel}
      >
        <X size={12} />
      </IconButton>
    </div>
  );
}

/** Bottom bar: running operations with progress and cancel (UI-7), and the version. */
export function StatusBar() {
  const { t } = useTranslation();
  const [backend, setBackend] = useState<Backend>({ state: "loading" });
  const running = useTasks((state) => state.running);
  const tasks = Object.values(running).filter((task) => task !== undefined);

  useEffect(() => {
    let cancelled = false;
    ipc.appInfo().then(
      (info) => !cancelled && setBackend({ state: "ready", info }),
      (error: unknown) =>
        !cancelled && setBackend({ state: "failed", error: toAppError(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-subtle bg-surface px-3 text-xs">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        {tasks.map((task) => (
          <TaskItem key={task.id} task={task} />
        ))}
      </div>
      {backend.state === "loading" ? (
        <span className="text-muted">{t("status.connecting")}</span>
      ) : null}
      {backend.state === "ready" ? (
        <span className="text-muted" title={backend.info.commit ?? undefined}>
          {t("status.version", { ...backend.info })}
          {backend.info.commit ? ` (${backend.info.commit})` : ""}
        </span>
      ) : null}
      {backend.state === "failed" ? (
        <span
          className="text-danger"
          role="alert"
          title={backend.error.detail ?? undefined}
        >
          {t("status.backendUnavailable")}: {errorReason(backend.error)}
        </span>
      ) : null}
    </footer>
  );
}
