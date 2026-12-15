import { recorded } from "../../app/undoActions";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { ipc, toAppError } from "../../services/ipc";
import {
  EMPTY_DRAFT,
  commitMessage,
  splitMessage,
  useCommitDrafts,
} from "../../stores/commitDrafts";
import { notifySuccess } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import { useTabs } from "../../stores/tabs";
import type { AppError } from "../../types/generated/AppError";
import { shortOid } from "../../utils/git";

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
  const [busy, setBusy] = useState(false);
  // While a merge, cherry-pick or revert waits, propose the message Git
  // prepared, as the reference does; a message already typed is kept.
  const operationKind = useRepoState(
    (state) => state.repos[path]?.snapshot?.info.operation?.kind ?? null,
  );
  useEffect(() => {
    if (!operationKind || operationKind === "bisect") return;
    let live = true;
    ipc.opMessage(path).then(
      (message) => {
        const draft = useCommitDrafts.getState().drafts[path];
        if (live && message && !draft?.summary && !draft?.description) {
          useCommitDrafts.getState().update(path, splitMessage(message));
        }
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [path, operationKind]);
  const [error, setError] = useState<AppError | null>(null);

  /** Turning amend on fills in the last message, unless something was typed already. */
  const setAmend = (amend: boolean) => {
    update(path, { amend });
    if (!amend || draft.summary.trim() || draft.description.trim()) return;
    ipc.commitLastMessage(path).then(
      (message) => {
        const current = useCommitDrafts.getState().drafts[path] ?? EMPTY_DRAFT;
        // Only if amend is still on and the user has not started typing meanwhile.
        if (
          message &&
          current.amend &&
          !current.summary &&
          !current.description
        ) {
          update(path, splitMessage(message));
        }
      },
      () => undefined,
    );
  };

  const summaryLength = draft.summary.trim().length;
  const ready = summaryLength > 0 && (staged > 0 || draft.amend) && !busy;

  const submit = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    recorded(path, draft.amend ? "amend" : "commit", {}, "soft", () =>
      ipc.commitCreate(path, commitMessage(draft), draft.amend),
    ).then(
        (result) => {
          clear(path);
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
      className="flex shrink-0 flex-col gap-2 border-t border-subtle p-3"
      style={{ height }}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.ctrlKey) {
          event.preventDefault();
          submit();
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
          className="h-8 w-full rounded border border-subtle bg-raised pl-2 pr-10 text-fg outline-none placeholder:text-muted focus:border-accent"
          value={draft.summary}
          onChange={(event) => {
            update(path, { summary: event.target.value });
          }}
        />
        <span
          className={`absolute right-2 top-1/2 -translate-y-1/2 text-xs tabular-nums ${counterClass}`}
        >
          {SUMMARY_LIMIT - summaryLength}
        </span>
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
      {error ? (
        <div
          role="alert"
          className="max-h-40 select-text overflow-auto rounded border border-danger p-2 text-xs"
        >
          <p className="text-danger">{t(`errors.${error.code}`)}</p>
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
      <Button
        type="submit"
        variant="primary"
        disabled={!ready}
        className="h-8 justify-center"
        title="Ctrl+Enter"
      >
        {busy
          ? t("commit.working")
          : draft.amend
            ? t("commit.amendButton")
            : staged > 0
              ? t("commit.button", { count: staged })
              : t("commit.nothingStaged")}
      </Button>
    </form>
  );
}
