import { recorded } from "../../app/undoActions";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { primaryKey } from "../../utils/platform";
import { shortcutLabel } from "../../app/shortcuts";

import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Loader2,
  Sparkles,
} from "lucide-react";

import { agentWrite } from "../../app/agentWriting";
import { syncActions } from "../../app/syncActions";
import { Button } from "../../components/ui/Button";
import { useSettings } from "../../stores/settings";
import { ipc, toAppError } from "../../services/ipc";
import {
  EMPTY_DRAFT,
  commitMessage,
  offerOperationMessage,
  splitMessage,
  useCommitDrafts,
  withdrawOperationMessage,
} from "../../stores/commitDrafts";
import { notifySuccess } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import { TaskLinks } from "../trackers/TaskLinks";
import { useTabs } from "../../stores/tabs";
import type { AppError } from "../../types/generated/AppError";
import { shortOid } from "../../utils/git";
import { errorReason } from "../../i18n/errorText";

/** Git's conventional limit for a commit summary line. */
const SUMMARY_LIMIT = 72;

interface CommitFormProps {
  path: string;
  staged: number;
  /** HEAD has a commit that can be amended. */
  canAmend: boolean;
  /** Height of the form; the description field takes what the rest leaves. */
  height: number;
}

/** Commit message and the commit / amend button (COMMIT-1, COMMIT-2). */
export function CommitForm({
  path,
  staged,
  canAmend,
  height,
}: CommitFormProps) {
  const { t } = useTranslation();
  const draft = useCommitDrafts((state) => state.drafts[path]) ?? EMPTY_DRAFT;
  const update = useCommitDrafts((state) => state.update);
  const clear = useCommitDrafts((state) => state.clear);
  const skipHooks = useCommitDrafts((state) => state.skipHooks[path] ?? false);
  const setSkipHooks = useCommitDrafts((state) => state.setSkipHooks);
  const optionsOpen = useSettings((state) => state.commitOptionsOpen);
  const pushAfter = useSettings((state) => state.commitPushAfter);
  const updateSettings = useSettings((state) => state.update);
  const [busy, setBusy] = useState(false);
  // The agent is writing the message (AIW-2).
  const [writing, setWriting] = useState(false);
  // While a merge, cherry-pick or revert waits, propose the message Git
  // prepared, as the reference does; a message already typed is kept.
  const branchName = useRepoState((state) => {
    const head = state.repos[path]?.snapshot?.head;
    return head?.kind === "branch" ? head.name : null;
  });
  const operationKind = useRepoState(
    (state) => state.repos[path]?.snapshot?.info.operation?.kind ?? null,
  );
  useEffect(() => {
    if (!operationKind || operationKind === "bisect") {
      // The operation is over: its message does not stay for the next commit.
      withdrawOperationMessage(path);
      return;
    }
    let live = true;
    ipc.opMessage(path).then(
      (message) => {
        if (live && message) offerOperationMessage(path, message);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [path, operationKind]);
  const [error, setError] = useState<AppError | null>(null);
  // In a rebase, cherry-pick or revert a commit is a step of the operation:
  // pushing then would send unfinished work (from a detached HEAD in a
  // rebase). A commit that concludes a merge may be pushed.
  const pushAllowed = !operationKind || operationKind === "merge";

  /**
   * With amend on, the last commit's message is filled in, as the reference
   * does: when it is turned on, and when the form opens with it on (a
   * restored tab). A message already typed is kept.
   */
  const amend = draft.amend;
  useEffect(() => {
    if (!amend) return;
    const empty = (d: typeof draft | undefined) =>
      !d?.summary.trim() && !d?.description.trim();
    if (!empty(useCommitDrafts.getState().drafts[path])) return;
    let live = true;
    ipc.commitLastMessage(path).then(
      (message) => {
        const current = useCommitDrafts.getState().drafts[path];
        // Only if amend is still on and nothing was typed meanwhile.
        if (live && message && current?.amend && empty(current))
          useCommitDrafts.getState().update(path, splitMessage(message));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [path, amend]);
  const setAmend = (on: boolean) => {
    update(path, { amend: on });
  };

  const summaryLength = draft.summary.trim().length;
  // Amending with no message at all keeps the last commit's message.
  const keepMessage =
    draft.amend && summaryLength === 0 && !draft.description.trim();
  const ready =
    (summaryLength > 0 || keepMessage) && (staged > 0 || draft.amend) && !busy;

  /** `push`: push afterwards whatever the "push after committing" option says. */
  const submit = (push = false) => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const skipHooks = useCommitDrafts.getState().skipHooks[path] ?? false;
    recorded(path, draft.amend ? "amend" : "commit", {}, "soft", async () => {
      const message = keepMessage
        ? ((await ipc.commitLastMessage(path)) ?? "")
        : commitMessage(draft);
      return ipc.commitCreate(path, message, draft.amend, skipHooks);
    })
      .then(
        (result) => {
          clear(path);
          // "Push after committing": the push reports itself.
          if (
            pushAllowed &&
            (push || useSettings.getState().commitPushAfter)
          )
            void syncActions.push(path);
          notifySuccess(
            t(draft.amend ? "commit.amended" : "commit.created", {
              oid: shortOid(result.oid),
            }),
            result.output || null,
          );
        },
        (thrown: unknown) => {
          setError(toAppError(thrown));
        },
      )
      .finally(() => {
        setBusy(false);
        void useRepoState.getState().refresh(path);
      });
  };

  const counterClass =
    summaryLength > SUMMARY_LIMIT
      ? "text-danger"
      : summaryLength > 50
        ? "text-accent"
        : "text-muted";

  return (
    <form
      className="flex shrink-0 flex-col gap-2 overflow-y-auto border-t border-subtle p-3"
      // In a low window the lists of files keep some room too. An error makes
      // the form higher instead of being squeezed into it.
      style={
        error
          ? {
              minHeight: `min(${String(height)}px, max(55%, 11rem))`,
              maxHeight: "max(55%, 11rem)",
            }
          : { height, maxHeight: "max(55%, 11rem)" }
      }
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && primaryKey(event)) {
          event.preventDefault();
          submit(event.shiftKey);
        }
      }}
    >
      <label className="flex items-center gap-2 text-xs text-muted">
        <input
          type="checkbox"
          checked={draft.amend}
          disabled={!canAmend}
          onChange={(event) => {
            setAmend(event.target.checked);
          }}
        />
        {t("commit.amend")}
      </label>
      <div className="relative">
        <input
          aria-label={t("commit.summary")}
          placeholder={t("commit.summary")}
          className="h-8 w-full rounded border border-subtle bg-raised pl-2 pr-16 text-fg outline-none placeholder:text-muted focus:border-accent"
          value={draft.summary}
          onChange={(event) => {
            update(path, { summary: event.target.value });
          }}
        />
        <span
          className={`absolute right-9 top-1/2 -translate-y-1/2 text-xs tabular-nums ${counterClass}`}
        >
          {SUMMARY_LIMIT - summaryLength}
        </span>
        <button
          type="button"
          aria-label={t("writing.commitButton")}
          title={t("writing.commitButton")}
          disabled={writing || (staged === 0 && !draft.amend)}
          className="absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded border border-accent/60 text-accent hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => {
            setWriting(true);
            setError(null);
            agentWrite(path, { kind: "commit", amend: draft.amend })
              .then(
                (written) => {
                  update(path, {
                    summary: written.title,
                    description: written.body,
                  });
                },
                (thrown: unknown) => {
                  setError(toAppError(thrown));
                },
              )
              .finally(() => {
                setWriting(false);
              });
          }}
        >
          {writing ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Sparkles size={13} />
          )}
        </button>
      </div>
      <textarea
        aria-label={t("commit.description")}
        placeholder={t("commit.description")}
        className="min-h-12 flex-1 resize-none rounded border border-subtle bg-raised p-2 text-fg outline-none placeholder:text-muted focus:border-accent"
        value={draft.description}
        onChange={(event) => {
          update(path, { description: event.target.value });
        }}
      />
      <div className="flex flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            aria-expanded={optionsOpen}
            className="flex shrink-0 items-center gap-1 self-start text-xs text-muted hover:text-fg"
            onClick={() => {
              updateSettings({ commitOptionsOpen: !optionsOpen });
            }}
          >
            {optionsOpen ? (
              <ChevronDown size={13} />
            ) : (
              <ChevronRight size={13} />
            )}
            {t("commit.options")}
            {!optionsOpen && (pushAfter || skipHooks) ? (
              <span className="text-accent">
                ·{" "}
                {[
                  pushAfter ? t("commit.pushAfterShort") : null,
                  skipHooks ? t("commit.skipHooksShort") : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            ) : null}
          </button>
          {/* Tasks named in the message or the branch, as links to their
              tracker; on the same line, so the form keeps its height. */}
          <div className="ml-auto flex min-w-0 justify-end overflow-hidden">
            <TaskLinks texts={[draft.summary, draft.description, branchName]} />
          </div>
        </div>
        {optionsOpen ? (
          <div className="flex flex-col gap-1 pl-4">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={pushAfter}
                onChange={(event) => {
                  updateSettings({ commitPushAfter: event.target.checked });
                }}
              />
              {t("commit.pushAfter")}
            </label>
            <label
              className="flex items-center gap-2 text-xs"
              title={t("commit.skipHooksHint")}
            >
              <input
                type="checkbox"
                checked={skipHooks}
                onChange={(event) => {
                  setSkipHooks(path, event.target.checked);
                }}
              />
              {t("commit.skipHooks")}
              {skipHooks ? (
                <span className="text-caution">
                  {t("commit.skipHooksWarn")}
                </span>
              ) : null}
            </label>
          </div>
        ) : null}
      </div>
      {error ? (
        <div
          role="alert"
          className="max-h-40 shrink-0 select-text overflow-auto rounded border border-danger p-2 text-xs"
        >
          <p className="text-danger">{errorReason(error)}</p>
          {error.code === "identity_missing" ? (
            <button
              type="button"
              className="mt-1 text-accent hover:underline"
              onClick={() => {
                useTabs.getState().showSettings();
              }}
            >
              {t("commit.setIdentity")}
            </button>
          ) : null}
          {error.detail ? (
            <pre className="mt-1 whitespace-pre-wrap font-mono text-muted">
              {error.detail}
            </pre>
          ) : null}
        </div>
      ) : null}
      {/* Disabled, they look like the disabled stage / unstage buttons. */}
      <div className="flex gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={!ready}
          className="h-8 min-w-0 flex-1 justify-center disabled:border disabled:border-accent disabled:bg-accent/15 disabled:text-fg disabled:hover:bg-accent/15"
          title={shortcutLabel("Ctrl+Enter")}
        >
          {busy
            ? t("commit.working")
            : draft.amend
              ? t("commit.amendButton")
              : staged > 0
                ? t("commit.button", { count: staged })
                : t("commit.nothingStaged")}
        </Button>
        {/* With "push after committing" on, the main button already pushes. */}
        {pushAfter || !pushAllowed ? null : (
          <Button
            variant="primary"
            disabled={!ready}
            className="h-8 shrink-0 justify-center px-2 text-[11px] disabled:border disabled:border-accent disabled:bg-accent/15 disabled:text-fg disabled:hover:bg-accent/15"
            title={`${t("commit.andPushHint")} (${shortcutLabel("Ctrl+Shift+Enter")})`}
            onClick={() => {
              submit(true);
            }}
          >
            <ArrowUp size={13} />
            {t(draft.amend ? "commit.amendAndPush" : "commit.andPush")}
          </Button>
        )}
      </div>
    </form>
  );
}
