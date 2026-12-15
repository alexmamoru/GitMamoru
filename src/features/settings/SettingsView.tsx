import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import {
  allCommands,
  commandUsing,
  effectiveShortcut,
} from "../../app/commands";
import { shortcutOf } from "../../app/shortcuts";
import { Button } from "../../components/ui/Button";
import { PhaseBadge } from "../../components/ui/PhaseBadge";
import { GitSettings } from "./GitSettings";
import { DiffSettings } from "./DiffSettings";
import { GraphSettings } from "./GraphSettings";
import { SyncSettings } from "./SyncSettings";
import { availableLanguages } from "../../i18n";
import { useSettings } from "../../stores/settings";
import {
  NOTIFY_SECONDS,
  type Theme,
  clamp,
} from "../../stores/settingsModel";
import { useUi } from "../../stores/ui";

const SECTIONS = [
  "appearance",
  "git",
  "sync",
  "graph",
  "diff",
  "shortcuts",
  "notifications",
  "planned",
] as const;
type SettingsSection = (typeof SECTIONS)[number];

/** Settings that depend on features of later phases, with the phase that adds them. */
const PLANNED: { key: string; phase: number }[] = [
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

/** Keyboard shortcuts, changeable per command (SET-8). */
function Shortcuts() {
  const { t } = useTranslation();
  const overrides = useSettings((state) => state.shortcuts);
  const update = useSettings((state) => state.update);
  const [recording, setRecording] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(
    null,
  );
  const set = (id: string, value: string | null | undefined) => {
    const others = Object.fromEntries(
      Object.entries(overrides).filter(([key]) => key !== id),
    );
    update({
      shortcuts: value === undefined ? others : { ...others, [id]: value },
    });
  };
  const record = (id: string, event: ReactKeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setRecording(null);
      return;
    }
    const shortcut = shortcutOf(event);
    if (!shortcut) return;
    const other = commandUsing(shortcut, id);
    if (other) {
      setProblem({
        id,
        text: t("settings.shortcuts.taken", {
          shortcut,
          command: t(other.titleKey),
        }),
      });
      return;
    }
    setProblem(null);
    setRecording(null);
    const command = allCommands().find((c) => c.id === id);
    set(id, shortcut === command?.shortcut ? undefined : shortcut);
  };
  return (
    <>
      <p className="py-3 text-muted">{t("settings.shortcuts.how")}</p>
      <table className="w-full text-left">
        <thead className="text-xs uppercase tracking-wide text-muted">
          <tr>
            <th className="py-1.5 font-medium">
              {t("settings.shortcuts.command")}
            </th>
            <th className="py-1.5 font-medium">
              {t("settings.shortcuts.shortcut")}
            </th>
            <th />
          </tr>
        </thead>
        <tbody>
          {allCommands().map((command) => {
            const current = effectiveShortcut(command);
            const changed = command.id in overrides;
            const active = recording === command.id;
            return (
              <tr key={command.id} className="border-t border-subtle">
                <td className="py-1.5">
                  {t(command.titleKey)}
                  {problem?.id === command.id ? (
                    <p className="text-xs text-danger">{problem.text}</p>
                  ) : null}
                </td>
                <td className="py-1.5">
                  <button
                    type="button"
                    data-recording-shortcut={active || undefined}
                    title={t("settings.shortcuts.change")}
                    className={`min-w-28 rounded border px-2 py-0.5 text-left font-mono text-xs ${active ? "border-accent text-accent" : "border-subtle text-muted hover:text-fg"}`}
                    onClick={() => {
                      setProblem(null);
                      setRecording(active ? null : command.id);
                    }}
                    onBlur={() => {
                      if (active) setRecording(null);
                    }}
                    onKeyDown={(event) => {
                      if (active) record(command.id, event);
                    }}
                  >
                    {active
                      ? t("settings.shortcuts.press")
                      : (current ?? t("settings.shortcuts.none"))}
                  </button>
                  {changed ? (
                    <span className="ml-2 text-xs text-muted">
                      {t("settings.shortcuts.changed")}
                    </span>
                  ) : null}
                </td>
                <td className="py-1.5 text-right">
                  {current ? (
                    <Button
                      className="h-6"
                      onClick={() => {
                        set(command.id, null);
                      }}
                    >
                      {t("settings.shortcuts.remove")}
                    </Button>
                  ) : null}
                  {changed ? (
                    <Button
                      className="h-6"
                      onClick={() => {
                        set(command.id, undefined);
                      }}
                    >
                      {t("settings.shortcuts.reset")}
                    </Button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {Object.keys(overrides).length > 0 ? (
        <Button
          className="mt-3 border border-subtle"
          onClick={() => {
            update({ shortcuts: {} });
          }}
        >
          {t("settings.shortcuts.resetAll")}
        </Button>
      ) : null}
    </>
  );
}

/** Which notices appear and for how long (SET-10). */
function Notifications() {
  const { t } = useTranslation();
  const notifySuccess = useSettings((state) => state.notifySuccess);
  const notifySeconds = useSettings((state) => state.notifySeconds);
  const update = useSettings((state) => state.update);
  return (
    <>
      <Field
        label={t("settings.notifications.success")}
        hint={t("settings.notifications.successHint")}
      >
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={notifySuccess}
            onChange={(event) => {
              update({ notifySuccess: event.target.checked });
            }}
          />
          {t("settings.notifications.successLabel")}
        </label>
      </Field>
      <Field
        label={t("settings.notifications.seconds")}
        hint={t("settings.notifications.secondsHint")}
      >
        <input
          type="number"
          min={NOTIFY_SECONDS.min}
          max={NOTIFY_SECONDS.max}
          className="h-8 w-24 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent"
          value={notifySeconds}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value))
              update({ notifySeconds: clamp(value, NOTIFY_SECONDS) });
          }}
        />
      </Field>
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
  notifications: Notifications,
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
