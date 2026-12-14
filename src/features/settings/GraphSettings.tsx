import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useSettings } from "../../stores/settings";
import type { GraphDensity } from "../../stores/settingsModel";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-subtle py-4">
      <span className="font-medium">{label}</span>
      {children}
    </div>
  );
}

/** Commit graph preferences (SET-7). */
export function GraphSettings() {
  const { t } = useTranslation();
  const settings = useSettings();
  const densities: GraphDensity[] = ["comfortable", "compact"];
  const columns = [
    ["graphShowAuthor", "author"],
    ["graphShowDate", "date"],
    ["graphShowSha", "sha"],
  ] as const;

  return (
    <>
      <Field label={t("settings.graph.density")}>
        <div role="radiogroup" aria-label={t("settings.graph.density")} className="flex gap-2">
          {densities.map((density) => (
            <label
              key={density}
              className="flex h-7 cursor-default items-center rounded border border-subtle px-2.5 has-checked:border-accent has-checked:text-accent"
            >
              <input
                type="radio"
                name="graph-density"
                className="sr-only"
                checked={settings.graphDensity === density}
                onChange={() => {
                  settings.update({ graphDensity: density });
                }}
              />
              {t(`settings.graph.densities.${density}`)}
            </label>
          ))}
        </div>
      </Field>
      <Field label={t("settings.graph.columns")}>
        {columns.map(([key, name]) => (
          <label key={key} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings[key]}
              onChange={(event) => {
                settings.update({ [key]: event.target.checked });
              }}
            />
            {t(`graph.columns.${name}`)}
          </label>
        ))}
      </Field>
    </>
  );
}
