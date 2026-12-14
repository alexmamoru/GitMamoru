import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { BUNDLED_LANGUAGES, isBundledLanguage } from "../i18n";
import { ipc } from "../services/ipc";
import { useSettings } from "../stores/settings";
import type { AppError } from "../types/generated/AppError";
import type { AppInfo } from "../types/generated/AppInfo";

type Backend =
  | { state: "loading" }
  | { state: "ready"; info: AppInfo }
  | { state: "failed"; error: AppError };

function BackendStatus() {
  const { t } = useTranslation();
  const [backend, setBackend] = useState<Backend>({ state: "loading" });

  useEffect(() => {
    let cancelled = false;
    ipc.appInfo().then(
      (info) => !cancelled && setBackend({ state: "ready", info }),
      (error: AppError) => !cancelled && setBackend({ state: "failed", error }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (backend.state === "loading") return <span className="text-muted">{t("status.connecting")}</span>;
  if (backend.state === "failed") {
    const { error } = backend;
    return (
      <span className="text-danger" role="alert" title={error.detail ?? undefined}>
        {t("status.backendUnavailable")}: {t(`errors.${error.code}`)}
      </span>
    );
  }
  return <span className="text-muted">{t("status.backend", { ...backend.info })}</span>;
}

export function StatusBar() {
  const { t } = useTranslation();
  const { theme, language, setTheme, setLanguage } = useSettings();
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <footer className="flex h-7 shrink-0 items-center gap-3 border-t border-subtle bg-surface px-3 text-xs">
      <BackendStatus />
      <div className="ml-auto flex items-center gap-2">
        <select
          aria-label={t("settings.language.label")}
          className="h-6 rounded border border-subtle bg-raised px-1 py-0 leading-5 text-fg"
          value={language}
          onChange={(event) => isBundledLanguage(event.target.value) && setLanguage(event.target.value)}
        >
          {Object.entries(BUNDLED_LANGUAGES).map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        <Button
          className="h-5"
          onClick={() => setTheme(nextTheme)}
          title={t(nextTheme === "light" ? "settings.theme.switchToLight" : "settings.theme.switchToDark")}
        >
          {t(`settings.theme.${theme}`)}
        </Button>
      </div>
    </footer>
  );
}
