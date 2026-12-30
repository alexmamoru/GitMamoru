import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useSettings } from "../../stores/settings";
import type { DiffLayout } from "../../stores/settingsModel";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-subtle py-4">
      <span className="font-medium">{label}</span>
      {children}
    </div>
  );
}

/** Diff preferences (SET-6). */
export function DiffSettings() {
  const { t } = useTranslation();
  const settings = useSettings();
  const layouts: DiffLayout[] = ["unified", "split"];
  const toggles = [
    ["diffWordDiff", "wordDiff"],
    ["diffSyntax", "syntax"],
    ["diffAnnotate", "annotate"],
    ["diffIgnoreWhitespace", "ignoreWhitespace"],
  ] as const;
  return (
    <>
      <Field label={t("settings.diff.layout")}>
        <div
          role="radiogroup"
          aria-label={t("settings.diff.layout")}
          className="flex gap-2"
        >
          {layouts.map((layout) => (
            <label
              key={layout}
              className="flex h-7 cursor-pointer items-center rounded border border-subtle px-2.5 has-checked:border-accent has-checked:text-accent"
            >
              <input
                type="radio"
                name="diff-layout"
                className="sr-only"
                checked={settings.diffLayout === layout}
                onChange={() => {
                  settings.update({ diffLayout: layout });
                }}
              />
              {t(`diff.${layout}`)}
            </label>
          ))}
        </div>
      </Field>
      <Field label={t("settings.diff.display")}>
        {toggles.map(([key, name]) => (
          <label key={key} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings[key]}
              onChange={(event) => {
                settings.update({ [key]: event.target.checked });
              }}
            />
            {t(`settings.diff.${name}`)}
          </label>
        ))}
      </Field>
    </>
  );
}
