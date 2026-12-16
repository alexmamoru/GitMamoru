/**
 * Settings > Agent writing (AIW-5): the agent command used to write commit
 * messages, merge requests and explanations, and the user's instructions,
 * global and per kind, with ready-made phrases to add.
 */
import { useTranslation } from "react-i18next";

import { useSettings } from "../../stores/settings";
import {
  clamp,
  MAX_FILE_LINES,
  WRITING_KINDS,
  type WritingKindId,
  type WritingSettings,
} from "../../stores/settingsModel";

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  ru: "Russian",
  uk: "Ukrainian",
};

/** Phrases added to the instructions; the label is translated, the text is for the agent. */
const PHRASES: Record<"global" | WritingKindId, { id: string; text: string }[]> =
  {
    global: [
      { id: "language", text: "Respond in {language}." },
      { id: "concise", text: "Keep responses concise." },
      { id: "imperative", text: "Use the imperative mood." },
      { id: "technical", text: "Use a technical tone." },
      { id: "casual", text: "Use a casual tone." },
    ],
    commit: [
      {
        id: "conventional",
        text: "Use the Conventional Commits format: type(scope): summary, with a lowercase type such as feat, fix, docs, refactor, test or chore.",
      },
      { id: "limit50", text: "Keep the title within 50 characters." },
      {
        id: "issue",
        text: "Include the task or issue number from the branch name in the title.",
      },
      { id: "noBody", text: "Write the title only, without a description." },
      {
        id: "whatWhy",
        text: "In the description, explain what changed and why, not how.",
      },
      { id: "imperative", text: "Write the title in the imperative mood." },
    ],
    mergeRequest: [
      { id: "testing", text: "Add a section on how to test the changes." },
      { id: "breaking", text: "List breaking changes, if any." },
      {
        id: "reviewers",
        text: "Add guidance for reviewers: where to look first.",
      },
      { id: "commits", text: "Summarize the commits as a bullet list." },
    ],
    explain: [
      {
        id: "impact",
        text: "Explain the impact for users and for the business.",
      },
      { id: "bullets", text: "Use bullet points." },
      { id: "components", text: "Name the affected components and files." },
      { id: "beginner", text: "Use beginner-friendly language." },
    ],
    resolve: [
      {
        id: "both",
        text: "Keep the changes of both sides when they are compatible.",
      },
      {
        id: "current",
        text: "When the sides cannot be combined, prefer the current side (ours).",
      },
      {
        id: "incoming",
        text: "When the sides cannot be combined, prefer the incoming side (theirs).",
      },
      { id: "style", text: "Keep the code style of the surrounding lines." },
      {
        id: "noDuplicates",
        text: "Do not duplicate code that both sides added in the same way.",
      },
    ],
  };

const input =
  "h-8 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent";
const area =
  "min-h-24 resize-y rounded border border-subtle bg-raised p-2 text-xs text-fg outline-none focus:border-accent";

function Instructions({
  group,
  value,
  onChange,
}: {
  group: "global" | WritingKindId;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const language = LANGUAGE_NAMES[i18n.language] ?? "English";
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium">
        {t("settings.writing.instructions")}
      </span>
      <div className="flex flex-wrap gap-1">
        {PHRASES[group].map((phrase) => {
          const text = phrase.text.replace("{language}", language);
          const added = value.includes(text);
          return (
            <button
              key={phrase.id}
              type="button"
              disabled={added}
              title={text}
              className="rounded border border-subtle px-1.5 py-0.5 text-xs text-muted hover:border-accent hover:text-fg disabled:opacity-40"
              onClick={() => {
                const trimmed = value.trimEnd();
                onChange(trimmed ? `${trimmed}\n${text}` : text);
              }}
            >
              {t(`settings.writing.phrases.${group}.${phrase.id}`)}
            </button>
          );
        })}
      </div>
      <textarea
        aria-label={t("settings.writing.instructions")}
        className={area}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </div>
  );
}

export function WritingSettingsView() {
  const { t } = useTranslation();
  const writing = useSettings((state) => state.writing);
  const update = useSettings((state) => state.update);
  const set = (patch: Partial<WritingSettings>) => {
    update({ writing: { ...writing, ...patch } });
  };
  return (
    <>
      <p className="py-3 text-muted">{t("settings.writing.intro")}</p>
      <div className="flex flex-col gap-1.5 border-b border-subtle pb-4">
        <span className="font-medium">{t("settings.writing.command")}</span>
        <input
          aria-label={t("settings.writing.command")}
          className={input}
          placeholder="claude -p"
          value={writing.command}
          onChange={(event) => {
            set({ command: event.target.value });
          }}
        />
        <span className="select-text text-xs text-muted">
          {t("settings.writing.commandHint")}
        </span>
      </div>
      <div className="flex flex-col gap-1.5 border-b border-subtle py-4">
        <span className="font-medium">{t("settings.writing.maxLines")}</span>
        <input
          type="number"
          aria-label={t("settings.writing.maxLines")}
          min={MAX_FILE_LINES.min}
          max={MAX_FILE_LINES.max}
          className={`${input} w-28`}
          value={writing.maxFileLines}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value))
              set({ maxFileLines: clamp(value, MAX_FILE_LINES) });
          }}
        />
        <span className="select-text text-xs text-muted">
          {t("settings.writing.maxLinesHint")}
        </span>
      </div>
      <section className="flex flex-col gap-2 border-b border-subtle py-4">
        <h3 className="font-medium">{t("settings.writing.global")}</h3>
        <Instructions
          group="global"
          value={writing.global}
          onChange={(global) => {
            set({ global });
          }}
        />
        <span className="text-xs text-muted">
          {t("settings.writing.globalHint")}
        </span>
      </section>
      {WRITING_KINDS.map((kind) => (
        <section
          key={kind}
          className="flex flex-col gap-2 border-b border-subtle py-4"
        >
          <h3 className="font-medium">{t(`settings.writing.kinds.${kind}`)}</h3>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium">
              {t("settings.writing.kindCommand")}
            </span>
            <input
              className={input}
              placeholder={writing.command || "claude -p"}
              value={writing[kind].command}
              onChange={(event) => {
                set({
                  [kind]: { ...writing[kind], command: event.target.value },
                });
              }}
            />
          </label>
          <Instructions
            group={kind}
            value={writing[kind].instructions}
            onChange={(instructions) => {
              set({ [kind]: { ...writing[kind], instructions } });
            }}
          />
          <span className="text-xs text-muted">
            {t(`settings.writing.kindHints.${kind}`)}
          </span>
        </section>
      ))}
    </>
  );
}
