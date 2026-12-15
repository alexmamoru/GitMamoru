import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { TextField } from "../../components/ui/TextField";
import { useSettings } from "../../stores/settings";
import { AUTO_FETCH, type PullButton } from "../../stores/settingsModel";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-subtle py-4">
      <span className="font-medium">{label}</span>
      {children}
    </div>
  );
}

/** Pull, fetch and default branch preferences (SET-5). */
export function SyncSettings() {
  const { t } = useTranslation();
  const settings = useSettings();
  const choices: PullButton[] = [
    "fetchAll",
    "merge",
    "fastForwardOnly",
    "rebase",
  ];
  return (
    <>
      <Field label={t("settings.sync.pullMode")}>
        <div
          role="radiogroup"
          aria-label={t("settings.sync.pullMode")}
          className="flex flex-col gap-1.5"
        >
          {choices.map((mode) => (
            <label key={mode} className="flex items-start gap-2">
              <input
                type="radio"
                name="pull-mode"
                className="mt-1"
                checked={settings.pullButton === mode}
                onChange={() => {
                  settings.update(
                    mode === "fetchAll"
                      ? { pullButton: mode }
                      : { pullButton: mode, pullMode: mode },
                  );
                }}
              />
              <span>
                {mode === "fetchAll"
                  ? t("sync.fetchAll")
                  : t(`sync.pullModes.${mode}`)}
                <span className="block text-xs text-muted">
                  {t(`settings.sync.pullHints.${mode}`)}
                </span>
              </span>
            </label>
          ))}
        </div>
      </Field>
      <Field label={t("settings.sync.fetch")}>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.fetchPrune}
            onChange={(event) => {
              settings.update({ fetchPrune: event.target.checked });
            }}
          />
          {t("settings.sync.prune")}
        </label>
        <label className="flex items-center gap-2">
          {t("settings.sync.autoFetch")}
          <input
            type="number"
            min={AUTO_FETCH.min}
            max={AUTO_FETCH.max}
            step={1}
            className="h-7 w-16 rounded border border-subtle bg-canvas px-2 text-right"
            value={settings.autoFetchMinutes}
            onChange={(event) => {
              const value = Math.round(Number(event.target.value));
              if (Number.isFinite(value)) {
                settings.update({
                  autoFetchMinutes: Math.min(
                    AUTO_FETCH.max,
                    Math.max(AUTO_FETCH.min, value),
                  ),
                });
              }
            }}
          />
        </label>
        <span className="text-xs text-muted">
          {t("settings.sync.autoFetchHint")}
        </span>
      </Field>
      <Field label={t("settings.sync.tabs")}>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.rememberTabs}
            onChange={(event) => {
              settings.update({ rememberTabs: event.target.checked });
            }}
          />
          {t("settings.sync.rememberTabs")}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.confirmCloseTab}
            onChange={(event) => {
              settings.update({ confirmCloseTab: event.target.checked });
            }}
          />
          {t("settings.sync.confirmCloseTab")}
        </label>
      </Field>
      <Field label={t("settings.sync.merge")}>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.deleteOrigFiles}
            onChange={(event) => {
              settings.update({ deleteOrigFiles: event.target.checked });
            }}
          />
          {t("settings.sync.deleteOrig")}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.conflictDetection}
            onChange={(event) => {
              settings.update({ conflictDetection: event.target.checked });
            }}
          />
          {t("settings.sync.conflictDetection")}
        </label>
        <span className="text-xs text-muted">
          {t("settings.sync.conflictDetectionHint")}
        </span>
      </Field>
      <Field label={t("settings.sync.defaultBranchTitle")}>
        <TextField
          label={t("settings.sync.defaultBranch")}
          value={settings.defaultBranch}
          onChange={(value) => {
            settings.update({ defaultBranch: value });
          }}
          monospace
          placeholder={t("dialogs.init.branchPlaceholder")}
          hint={t("settings.sync.defaultBranchHint")}
        />
      </Field>
    </>
  );
}
