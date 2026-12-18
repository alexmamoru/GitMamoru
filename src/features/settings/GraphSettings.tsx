import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useSettings } from "../../stores/settings";
import { Button } from "../../components/ui/Button";
import {
  type AvatarStyle,
  type GraphStyle,
  nextZoom,
} from "../../stores/settingsModel";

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
  const styles: GraphStyle[] = ["full", "compact"];
  const avatars: AvatarStyle[] = ["identicon", "initials"];
  const columns = [
    ["graphShowAuthor", "author"],
    ["graphShowDate", "date"],
    ["graphShowSha", "sha"],
  ] as const;

  return (
    <>
      <Field label={t("settings.graph.style")}>
        <div
          role="radiogroup"
          aria-label={t("settings.graph.style")}
          className="flex gap-2"
        >
          {styles.map((style) => (
            <label
              key={style}
              className="flex h-7 cursor-pointer items-center rounded border border-subtle px-2.5 has-checked:border-accent has-checked:text-accent"
            >
              <input
                type="radio"
                name="graph-style"
                className="sr-only"
                checked={settings.graphStyle === style}
                onChange={() => {
                  settings.update({ graphStyle: style });
                }}
              />
              {t(`settings.graph.styles.${style}`)}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted">
          {t(`settings.graph.styleHints.${settings.graphStyle}`)}
        </p>
      </Field>
      {settings.graphStyle === "full" ? (
        <Field label={t("settings.graph.avatars")}>
          <div
            role="radiogroup"
            aria-label={t("settings.graph.avatars")}
            className="flex gap-2"
          >
            {avatars.map((style) => (
              <label
                key={style}
                className="flex h-7 cursor-pointer items-center rounded border border-subtle px-2.5 has-checked:border-accent has-checked:text-accent"
              >
                <input
                  type="radio"
                  name="graph-avatars"
                  className="sr-only"
                  checked={settings.graphAvatars === style}
                  onChange={() => {
                    settings.update({ graphAvatars: style });
                  }}
                />
                {t(`settings.graph.avatarStyles.${style}`)}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted">
            {t("settings.graph.avatarsHint")}
          </p>
        </Field>
      ) : null}
      <Field label={t("settings.graph.zoom")}>
        <div className="flex items-center gap-2">
          <Button
            className="border border-subtle"
            aria-label={t("commands.items.zoomOut")}
            onClick={() => {
              settings.update({ graphZoom: nextZoom(settings.graphZoom, -1) });
            }}
          >
            −
          </Button>
          <span className="w-12 text-center tabular-nums">
            {Math.round(settings.graphZoom * 100)} %
          </span>
          <Button
            className="border border-subtle"
            aria-label={t("commands.items.zoomIn")}
            onClick={() => {
              settings.update({ graphZoom: nextZoom(settings.graphZoom, 1) });
            }}
          >
            +
          </Button>
          <Button
            className="border border-subtle"
            disabled={settings.graphZoom === 1}
            onClick={() => {
              settings.update({ graphZoom: 1 });
            }}
          >
            100 %
          </Button>
        </div>
        <p className="text-xs text-muted">{t("settings.graph.zoomHint")}</p>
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
        <p className="text-xs text-muted">
          {t("settings.graph.columnWidthHint")}
        </p>
      </Field>
      <Field label={t("settings.graph.commitGraph")}>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.graphCommitGraph}
            onChange={(event) => {
              settings.update({ graphCommitGraph: event.target.checked });
            }}
          />
          {t("settings.graph.commitGraphLabel")}
        </label>
        <p className="text-xs text-muted">
          {t("settings.graph.commitGraphHint")}
        </p>
      </Field>
    </>
  );
}
