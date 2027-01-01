import { openLink } from "../../app/openLink";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import {
  allCommands,
  commandUsing,
  effectiveShortcut,
} from "../../app/commands";
import { shortcutLabel, shortcutOf } from "../../app/shortcuts";
import { Button } from "../../components/ui/Button";
import { GitSettings } from "./GitSettings";
import { IntegrationsSettings } from "./IntegrationsSettings";
import { DiffSettings } from "./DiffSettings";
import { GraphSettings } from "./GraphSettings";
import { SyncSettings } from "./SyncSettings";
import { availableLanguages } from "../../i18n";
import { checkForUpdate } from "../../app/updateActions";
import { useUpdates } from "../../stores/updates";
import { useSettings } from "../../stores/settings";
import {
  type AgentCommand,
  type TaskTracker,
  DEFAULT_AGENTS,
  NOTIFY_SECONDS,
  type DarkPalette,
  type Theme,
  agentHasHooks,
  clamp,
  nextUiScale,
} from "../../stores/settingsModel";
import { useUi } from "../../stores/ui";
import { ipc } from "../../services/ipc";
import type { AppInfo } from "../../types/generated/AppInfo";
import type { Browser } from "../../types/generated/Browser";
import { useTabs } from "../../stores/tabs";
import { LogOut } from "lucide-react";
import { taskLinks, trackerPattern, validTemplate } from "../../utils/trackers";
import { useProfiles } from "../../stores/profiles";
import { ProfileSettings } from "./ProfileSettings";
import { WritingSettingsView } from "./WritingSettings";

const SECTIONS = [
  "appearance",
  "profiles",
  "git",
  "sync",
  "graph",
  "diff",
  "shortcuts",
  "notifications",
  "browser",
  "integrations",
  "agents",
  "writing",
  "trackers",
  "about",
] as const;
type SettingsSection = (typeof SECTIONS)[number];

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
  const {
    theme,
    darkPalette,
    language,
    wrapTabs,
    fileIcons,
    uiScale,
    update,
  } = useSettings();
  const localesDirectory = useUi((state) => state.localesDirectory);
  const themes: Theme[] = ["dark", "light"];
  const palettes: DarkPalette[] = ["contrast", "soft"];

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
              className="flex h-7 cursor-pointer items-center gap-1.5 rounded border border-subtle px-2.5 has-checked:border-accent has-checked:text-accent"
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
        label={t("settings.palette.label")}
        hint={t("settings.palette.hint")}
      >
        <div
          role="radiogroup"
          aria-label={t("settings.palette.label")}
          className="flex gap-2"
        >
          {palettes.map((option) => (
            <label
              key={option}
              className="flex h-7 cursor-pointer items-center gap-1.5 rounded border border-subtle px-2.5 has-checked:border-accent has-checked:text-accent"
            >
              <input
                type="radio"
                name="darkPalette"
                className="sr-only"
                checked={darkPalette === option}
                onChange={() => update({ darkPalette: option })}
              />
              {t(`settings.palette.${option}`)}
            </label>
          ))}
        </div>
      </Field>
      <Field label={t("settings.scale.label")} hint={t("settings.scale.hint")}>
        <div className="flex items-center gap-2">
          <Button
            className="border border-subtle"
            aria-label={t("settings.scale.smaller")}
            disabled={uiScale === nextUiScale(uiScale, -1)}
            onClick={() => {
              update({ uiScale: nextUiScale(uiScale, -1) });
            }}
          >
            −
          </Button>
          <span className="w-12 text-center tabular-nums">
            {Math.round(uiScale * 100)} %
          </span>
          <Button
            className="border border-subtle"
            aria-label={t("settings.scale.larger")}
            disabled={uiScale === nextUiScale(uiScale, 1)}
            onClick={() => {
              update({ uiScale: nextUiScale(uiScale, 1) });
            }}
          >
            +
          </Button>
          <Button
            className="border border-subtle"
            disabled={uiScale === 1}
            onClick={() => {
              update({ uiScale: 1 });
            }}
          >
            100 %
          </Button>
        </div>
      </Field>
      <Field label={t("settings.tabs.label")} hint={t("settings.tabs.hint")}>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={wrapTabs}
            onChange={(event) => {
              update({ wrapTabs: event.target.checked });
            }}
          />
          {t("settings.tabs.wrap")}
        </label>
      </Field>
      <Field
        label={t("settings.fileIcons.label")}
        hint={t("settings.fileIcons.hint")}
      >
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={fileIcons}
            onChange={(event) => {
              update({ fileIcons: event.target.checked });
            }}
          />
          {t("settings.fileIcons.show")}
        </label>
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
          shortcut: shortcutLabel(shortcut),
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
                      : (current
                          ? shortcutLabel(current)
                          : t("settings.shortcuts.none"))}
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

/** The agent programs that can be started in worktrees (AGENT-3). */
function Agents() {
  const { t } = useTranslation();
  const agents = useSettings((state) => state.agents);
  const update = useSettings((state) => state.update);
  const [draft, setDraft] = useState(agents);
  const valid = (list: AgentCommand[]) =>
    list.length > 0 &&
    list.every(
      (a) => a.name.trim() && a.command.trim() && !/[\n\r]/.test(a.command),
    );
  const save = (list: AgentCommand[]) => {
    setDraft(list);
    if (valid(list))
      update({
        agents: list.map((a) => ({
          name: a.name.trim(),
          command: a.command.trim(),
        })),
      });
  };
  const change = (index: number, patch: Partial<AgentCommand>) => {
    save(draft.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  };
  return (
    <>
      <p className="py-3 text-muted">{t("settings.agents.intro")}</p>
      <ul className="flex flex-col gap-2">
        {draft.map((agent, index) => (
          <li key={index} className="flex items-center gap-2">
            <input
              aria-label={t("settings.agents.name")}
              placeholder={t("settings.agents.name")}
              className="h-8 w-40 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent"
              value={agent.name}
              onChange={(event) => {
                change(index, { name: event.target.value });
              }}
            />
            <input
              aria-label={t("settings.agents.command")}
              placeholder="claude"
              className="h-8 min-w-0 flex-1 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent"
              value={agent.command}
              onChange={(event) => {
                change(index, { command: event.target.value });
              }}
            />
            <span className="w-28 shrink-0 text-xs text-muted">
              {index === 0
                ? t("settings.agents.default")
                : agentHasHooks(agent.command)
                  ? t("settings.agents.withState")
                  : ""}
            </span>
            {index > 0 ? (
              <Button
                className="h-7"
                onClick={() => {
                  save([agent, ...draft.filter((_, i) => i !== index)]);
                }}
              >
                {t("settings.agents.makeDefault")}
              </Button>
            ) : null}
            <Button
              className="h-7"
              disabled={draft.length === 1}
              onClick={() => {
                save(draft.filter((_, i) => i !== index));
              }}
            >
              {t("settings.agents.remove")}
            </Button>
          </li>
        ))}
      </ul>
      {!valid(draft) ? (
        <p className="mt-2 text-xs text-danger">
          {t("settings.agents.invalid")}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <Button
          className="border border-subtle"
          onClick={() => {
            setDraft([...draft, { name: "", command: "" }]);
          }}
        >
          {t("settings.agents.add")}
        </Button>
        <Button
          className="border border-subtle"
          onClick={() => {
            save(DEFAULT_AGENTS);
          }}
        >
          {t("settings.agents.reset")}
        </Button>
      </div>
      <p className="mt-4 text-xs text-muted">{t("settings.agents.privacy")}</p>
    </>
  );
}

/**
 * Task trackers: each has a name, a regular expression that finds a task id
 * in commit titles and branch names, and a link template with `{id}`. A test
 * line shows the links a sample text gives.
 */
function Trackers() {
  const { t } = useTranslation();
  const trackers = useSettings((state) => state.taskTrackers);
  const update = useSettings((state) => state.update);
  const [draft, setDraft] = useState(trackers);
  const [sample, setSample] = useState(
    "#123456 - #98765 - Fix the menu",
  );
  const problem = (tracker: TaskTracker): string | null => {
    if (!tracker.name.trim()) return t("settings.trackers.needName");
    if (!trackerPattern(tracker.pattern))
      return t("settings.trackers.badPattern");
    if (!validTemplate(tracker.url)) return t("settings.trackers.badUrl");
    return null;
  };
  const save = (list: TaskTracker[]) => {
    setDraft(list);
    if (list.every((tracker) => problem(tracker) === null))
      update({
        taskTrackers: list.map((tracker) => ({
          name: tracker.name.trim(),
          pattern: tracker.pattern,
          url: tracker.url.trim(),
        })),
      });
  };
  const change = (index: number, patch: Partial<TaskTracker>) => {
    save(
      draft.map((tracker, i) =>
        i === index ? { ...tracker, ...patch } : tracker,
      ),
    );
  };
  const links = taskLinks(
    sample,
    draft.filter((tracker) => problem(tracker) === null),
  );
  const input =
    "h-8 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent";
  return (
    <>
      <p className="py-3 text-muted">{t("settings.trackers.intro")}</p>
      <ul className="flex flex-col gap-3">
        {draft.map((tracker, index) => {
          // A tracker just added says nothing until something is typed.
          const blank =
            !tracker.name.trim() && !tracker.pattern && !tracker.url.trim();
          const wrong = blank ? null : problem(tracker);
          const field = (
            label: string,
            hint: string,
            control: ReactNode,
          ) => (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium">{label}</span>
              {control}
              <span className="select-text text-xs text-muted">{hint}</span>
            </label>
          );
          return (
            <li
              key={index}
              className="flex flex-col gap-3 rounded border border-subtle p-3"
            >
              <div className="flex items-start gap-3">
                <div className="w-48">
                  {field(
                    t("settings.trackers.name"),
                    t("settings.trackers.nameHint"),
                    <input
                      className={input}
                      placeholder="Jira"
                      value={tracker.name}
                      onChange={(event) => {
                        change(index, { name: event.target.value });
                      }}
                    />,
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  {field(
                    t("settings.trackers.pattern"),
                    t("settings.trackers.patternHint"),
                    <input
                      className={`${input} font-mono text-xs`}
                      placeholder="#(\d{6,})"
                      value={tracker.pattern}
                      onChange={(event) => {
                        change(index, { pattern: event.target.value });
                      }}
                    />,
                  )}
                </div>
                <Button
                  className="mt-5 h-7"
                  onClick={() => {
                    save(draft.filter((_, i) => i !== index));
                  }}
                >
                  {t("settings.trackers.remove")}
                </Button>
              </div>
              {field(
                t("settings.trackers.url"),
                t("settings.trackers.urlHint"),
                <input
                  className={`${input} font-mono text-xs`}
                  placeholder="https://tracker.example.org/tasks/{id}"
                  value={tracker.url}
                  onChange={(event) => {
                    change(index, { url: event.target.value });
                  }}
                />,
              )}
              {wrong ? <p className="text-xs text-danger">{wrong}</p> : null}
            </li>
          );
        })}
      </ul>
      <div className="mt-3">
        <Button
          className="border border-subtle"
          onClick={() => {
            setDraft([...draft, { name: "", pattern: "", url: "" }]);
          }}
        >
          {t("settings.trackers.add")}
        </Button>
      </div>
      <div className="mt-5 flex flex-col gap-1.5 border-t border-subtle pt-4">
        <span className="font-medium">{t("settings.trackers.test")}</span>
        <input
          aria-label={t("settings.trackers.test")}
          className={`${input} font-mono text-xs`}
          value={sample}
          onChange={(event) => {
            setSample(event.target.value);
          }}
        />
        <p className="text-xs text-muted">
          {links.length === 0
            ? t("settings.trackers.noMatch")
            : links
                .map((link) => `${link.tracker} #${link.id} → ${link.url}`)
                .join("\n")}
        </p>
      </div>
      <p className="mt-4 text-xs text-muted">{t("settings.trackers.help")}</p>
    </>
  );
}

/** Which browser opens web links (merge requests, tasks, GitLab pages). */
function BrowserSettings() {
  const { t } = useTranslation();
  const browser = useSettings((state) => state.browser);
  const update = useSettings((state) => state.update);
  const [installed, setInstalled] = useState<Browser[] | null>(null);
  useEffect(() => {
    ipc.browsersList().then(setInstalled, () => {
      setInstalled([]);
    });
  }, []);
  const value =
    browser.kind === "app"
      ? `app:${browser.id}`
      : browser.kind === "command"
        ? "command"
        : "default";
  const missing =
    browser.kind === "app" &&
    installed !== null &&
    !installed.some((b) => b.id === browser.id);
  return (
    <>
      <Field
        label={t("settings.browser.label")}
        hint={t("settings.browser.hint")}
      >
        <select
          aria-label={t("settings.browser.label")}
          className="h-7 w-72 rounded border border-subtle bg-raised px-1.5 text-fg"
          value={value}
          onChange={(event) => {
            const picked = event.target.value;
            if (picked === "default") update({ browser: { kind: "default" } });
            else if (picked === "command")
              update({
                browser: {
                  kind: "command",
                  command: browser.kind === "command" ? browser.command : "",
                },
              });
            else
              update({
                browser: { kind: "app", id: picked.slice("app:".length) },
              });
          }}
        >
          <option value="default">{t("settings.browser.default")}</option>
          {(installed ?? []).map((b) => (
            <option key={b.id} value={`app:${b.id}`}>
              {b.name}
            </option>
          ))}
          {missing ? (
            <option value={value}>
              {t("settings.browser.missing", { id: browser.id })}
            </option>
          ) : null}
          <option value="command">{t("settings.browser.command")}</option>
        </select>
        {browser.kind === "command" ? (
          <div className="mt-2 flex flex-col gap-1">
            <input
              aria-label={t("settings.browser.command")}
              className="h-8 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent"
              placeholder="firefox -P work"
              value={browser.command}
              onChange={(event) => {
                update({
                  browser: { kind: "command", command: event.target.value },
                });
              }}
            />
            <span className="select-text text-xs text-muted">
              {t("settings.browser.commandHint")}
            </span>
          </div>
        ) : null}
        <div className="mt-2">
          <Button
            className="border border-subtle"
            onClick={() => {
              openLink("https://example.org/");
            }}
          >
            {t("settings.browser.test")}
          </Button>
        </div>
      </Field>
    </>
  );
}

/**
 * The version this is and where newer ones are (SET-11, as decided: no
 * updater yet; packages are installed by hand).
 */
function About() {
  const { t } = useTranslation();
  const checkUpdates = useSettings((state) => state.checkUpdates);
  const update = useSettings((state) => state.update);
  const checking = useUpdates((state) => state.checking);
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    ipc.appInfo().then(setInfo, () => {
      setInfo(null);
    });
  }, []);
  return (
    <>
      <Field label={t("settings.about.version")}>
        <span className="select-text font-mono">
          {info
            ? `${info.name} ${info.version}${info.commit ? ` (${info.commit})` : ""}`
            : "…"}
        </span>
      </Field>
      <Field
        label={t("settings.about.updates")}
        hint={t("settings.about.updatesHint")}
      >
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={checkUpdates}
            onChange={(event) => {
              update({ checkUpdates: event.target.checked });
            }}
          />
          {t("settings.about.checkUpdates")}
        </label>
        <div className="flex gap-2">
          <Button
            className="border border-subtle"
            disabled={checking}
            onClick={() => {
              void checkForUpdate(true);
            }}
          >
            {t("updates.checkNow")}
          </Button>
          <Button
            className="border border-subtle"
            onClick={() => {
              openLink(RELEASES_URL);
            }}
          >
            {t("settings.about.releases")}
          </Button>
        </div>
      </Field>
      <p className="py-3 text-xs text-muted">{t("settings.about.licence")}</p>
    </>
  );
}

const RELEASES_URL = "https://github.com/alexmamoru/GitMamoru/releases";

const CONTENT: Record<SettingsSection, () => ReactNode> = {
  appearance: Appearance,
  profiles: ProfileSettings,
  git: GitSettings,
  sync: SyncSettings,
  graph: GraphSettings,
  diff: DiffSettings,
  shortcuts: Shortcuts,
  notifications: Notifications,
  browser: BrowserSettings,
  integrations: IntegrationsSettings,
  agents: Agents,
  writing: WritingSettingsView,
  trackers: Trackers,
  about: About,
};

export function SettingsView() {
  const { t } = useTranslation();
  const chosen = useUi((state) => state.settingsSection);
  const setSection = useUi((state) => state.setSettingsSection);
  const section = SECTIONS.find((id) => id === chosen) ?? "appearance";
  const profile = useProfiles((state) => state.active);
  // Opened again, the settings start from the first section.
  useEffect(
    () => () => {
      setSection("appearance");
    },
    [setSection],
  );
  const Content = CONTENT[section];

  return (
    <div className="flex h-full">
      <nav
        aria-label={t("settings.title")}
        className="w-56 shrink-0 border-r border-subtle bg-surface p-2"
      >
        <button
          type="button"
          className="mb-1 flex h-8 w-full items-center gap-2 rounded px-2 text-left text-fg hover:bg-raised"
          onClick={() => {
            useTabs.getState().closeSettings();
          }}
        >
          <LogOut size={15} className="rotate-180" />
          {t("settings.exit")}
        </button>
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
      {section === "integrations" ? (
        // A second list next to the sections, as in the reference.
        <div className="min-w-0 flex-1">
          <Content key={profile} />
        </div>
      ) : (
        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-2xl p-6">
            <h2 className="text-lg font-semibold">
              {t(`settings.sections.${section}`)}
            </h2>
            <Content />
          </div>
        </div>
      )}
    </div>
  );
}
