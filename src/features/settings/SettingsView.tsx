import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { allCommands } from "../../app/commands";
import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { GitSettings } from "./GitSettings";
import { DiffSettings } from "./DiffSettings";
import { GraphSettings } from "./GraphSettings";
import { SyncSettings } from "./SyncSettings";
import { availableLanguages } from "../../i18n";
import { useSettings } from "../../stores/settings";
import type { Theme } from "../../stores/settingsModel";
import { useUi } from "../../stores/ui";

const SECTIONS = [
  "appearance",
  "git",
  "sync",
  "graph",
  "diff",
  "shortcuts",
  "planned",
] as const;
type SettingsSection = (typeof SECTIONS)[number];

/** Settings that depend on features of later phases, with the phase that adds them. */
const PLANNED: { key: string; phase: number }[] = [
  { key: "customShortcuts", phase: 6 },
  { key: "notifications", phase: 6 },
  { key: "gitlab", phase: 7 },
  { key: "updates", phase: 9 },
];

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 border-b border-subtle py-4">
      <span className="font-medium">{label}</span>
      {children}
      {hint ? <p className="select-text text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

function Appearance() {
  const { t } = useTranslation();
  const { theme, language, update } = useSettings();
  const localesDirectory = useUi((state) => state.localesDirectory);
  const themes: Theme[] = ["dark", "light"];

  return (
    <>
      <Field label={t("settings.theme.label")}>
        <div
          role="radiogroup"
          aria-label={t("settings.theme.label")}
          className="flex gap-2"
        >
          {themes.map((option) => (
            <label
              key={option}
              className="flex h-7 cursor-default items-center gap-1.5 rounded border border-subtle px-2.5 has-checked:border-accent has-checked:text-accent"
            >
              <input
                type="radio"
                name="theme"
                className="sr-only"
                checked={theme === option}
                onChange={() => update({ theme: option })}
              />
              {t(`settings.theme.${option}`)}
            </label>
          ))}
        </div>
      </Field>
      <Field
        label={t("settings.language.label")}
        hint={
          localesDirectory
            ? t("settings.language.hint", { directory: localesDirectory })
            : undefined
        }
      >
        <select
          aria-label={t("settings.language.label")}
          className="h-7 w-56 rounded border border-subtle bg-raised px-1.5 text-fg"
          value={language}
          onChange={(event) => update({ language: event.target.value })}
        >
          {availableLanguages().map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

function Shortcuts() {
  const { t } = useTranslation();
  const bound = allCommands().filter((command) => command.shortcut);
  return (
    <>
      <p className="flex items-center gap-2 py-3 text-muted">
        {t("settings.shortcuts.note")}
        <PhaseBadge phase={6} />
      </p>
      <table className="w-full text-left">
        <thead className="text-xs uppercase tracking-wide text-muted">
          <tr>
            <th className="py-1.5 font-medium">
              {t("settings.shortcuts.command")}
            </th>
            <th className="py-1.5 font-medium">
              {t("settings.shortcuts.shortcut")}
            </th>
          </tr>
        </thead>
        <tbody>
          {bound.map((command) => (
            <tr key={command.id} className="border-t border-subtle">
              <td className="py-1.5">{t(command.titleKey)}</td>
              <td className="py-1.5">
                <kbd className="font-mono text-xs text-muted">
                  {command.shortcut}
                </kbd>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Planned() {
  const { t } = useTranslation();
  return (
    <>
      <p className="py-3 text-muted">{t("settings.planned.intro")}</p>
      <ul>
        {PLANNED.map(({ key, phase }) => (
          <li
            key={key}
            className="flex items-center gap-2 border-t border-subtle py-2"
          >
            <span className="flex-1">{t(`settings.planned.items.${key}`)}</span>
            <PhaseBadge phase={phase} />
          </li>
        ))}
      </ul>
    </>
  );
}

const CONTENT: Record<SettingsSection, () => ReactNode> = {
  appearance: Appearance,
  git: GitSettings,
  sync: SyncSettings,
  graph: GraphSettings,
  diff: DiffSettings,
  shortcuts: Shortcuts,
  planned: Planned,
};

export function SettingsView() {
  const { t } = useTranslation();
  const [section, setSection] = useState<SettingsSection>("appearance");
  const Content = CONTENT[section];

  return (
    <div className="flex h-full">
      <nav
        aria-label={t("settings.title")}
        className="w-56 shrink-0 border-r border-subtle bg-surface p-2"
      >
        <h1 className="px-2 py-2 text-xs font-semibold uppercase tracking-wide text-muted">
          {t("settings.title")}
        </h1>
        {SECTIONS.map((id) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? "page" : undefined}
            className="flex h-8 w-full items-center rounded px-2 text-left hover:bg-raised aria-[current=page]:bg-raised aria-[current=page]:text-accent"
            onClick={() => setSection(id)}
          >
            {t(`settings.sections.${id}`)}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl p-6">
          <h2 className="text-lg font-semibold">
            {t(`settings.sections.${section}`)}
          </h2>
          <Content />
        </div>
      </div>
    </div>
  );
}
