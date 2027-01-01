import { useTranslation } from "react-i18next";

import type { AppError } from "../types/generated/AppError";
import { errorReason } from "../i18n/errorText";

/** Shown instead of the application when it cannot start, e.g. no database. */
export function FatalError({ error }: { error: AppError }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <h1 className="text-lg font-semibold text-danger">{t("fatal.title")}</h1>
      <p className="max-w-xl text-fg">{errorReason(error)}</p>
      {error.detail ? (
        <pre className="max-h-48 max-w-2xl select-text overflow-auto whitespace-pre-wrap rounded border border-subtle bg-surface p-3 text-left font-mono text-xs text-muted">
          {error.detail}
        </pre>
      ) : null}
      <p className="max-w-xl text-balance text-muted">{t("fatal.hint")}</p>
    </div>
  );
}
