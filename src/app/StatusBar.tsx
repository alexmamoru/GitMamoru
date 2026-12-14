import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { ipc, toAppError } from "../services/ipc";
import type { AppError } from "../types/generated/AppError";
import type { AppInfo } from "../types/generated/AppInfo";

type Backend = { state: "loading" } | { state: "ready"; info: AppInfo } | { state: "failed"; error: AppError };

/**
 * Bottom bar. The left side is reserved for running operations and their
 * progress, which arrive with the task infrastructure in Phase 2.
 */
export function StatusBar() {
  const { t } = useTranslation();
  const [backend, setBackend] = useState<Backend>({ state: "loading" });

  useEffect(() => {
    let cancelled = false;
    ipc.appInfo().then(
      (info) => !cancelled && setBackend({ state: "ready", info }),
      (error: unknown) => !cancelled && setBackend({ state: "failed", error: toAppError(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <footer className="flex h-7 shrink-0 items-center justify-end border-t border-subtle bg-surface px-3 text-xs">
      {backend.state === "loading" ? <span className="text-muted">{t("status.connecting")}</span> : null}
      {backend.state === "ready" ? <span className="text-muted">{t("status.version", { ...backend.info })}</span> : null}
      {backend.state === "failed" ? (
        <span className="text-danger" role="alert" title={backend.error.detail ?? undefined}>
          {t("status.backendUnavailable")}: {t(`errors.${backend.error.code}`)}
        </span>
      ) : null}
    </footer>
  );
}
