import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { operationActions } from "../../app/operationActions";
import { recorded } from "../../app/undoActions";
import { InteractiveRebase } from "../rebase/InteractiveRebase";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc, toAppError } from "../../services/ipc";
import { notifySuccess } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import { shortOid } from "../../utils/git";
import type { AppError } from "../../types/generated/AppError";
import { useOperationDialogs } from "../../stores/operationDialogs";

/** Confirmations before a reset or an abort (COMMIT-8, COMMIT-9, CONF-9). */
export function OperationDialogs({ path }: { path: string }) {
  const { t } = useTranslation();
  const dialog = useOperationDialogs((state) => state.dialogs[path]);
  const close = useOperationDialogs((state) => state.close);
  const [busy, setBusy] = useState(false);
  if (!dialog) return null;
  const done = () => {
    setBusy(false);
    close(path);
  };
  if (dialog.kind === "reword") {
    return (
      <Reword path={path} oid={dialog.oid} label={dialog.label} onDone={done} />
    );
  }
  if (dialog.kind === "interactive") {
    return (
      <InteractiveRebase
        path={path}
        base={dialog.base}
        baseLabel={dialog.label}
        branch={dialog.branch}
        onDone={done}
      />
    );
  }
  if (dialog.kind === "abort") {
    return (
      <ConfirmDialog
        title={t("operations.abortDialog.title", {
          operation: dialog.operation,
        })}
        confirmLabel={t("operations.abort")}
        danger
        busy={busy}
        onConfirm={() => {
          setBusy(true);
          void operationActions.step(path, "abort").finally(done);
        }}
        onCancel={done}
      >
        <p>{t("operations.abortDialog.text")}</p>
      </ConfirmDialog>
    );
  }
  return (
    <ConfirmDialog
      title={t("operations.resetDialog.title", {
        branch: dialog.branch ?? "HEAD",
        commit: dialog.label,
      })}
      confirmLabel={t(`operations.resetModes.${dialog.mode}`)}
      danger={dialog.mode === "hard"}
      busy={busy}
      onConfirm={() => {
        setBusy(true);
        void operationActions
          .reset(path, dialog.oid, dialog.label, dialog.mode)
          .finally(done);
      }}
      onCancel={done}
    >
      <p>{t(`operations.resetDialog.${dialog.mode}`)}</p>
      {dialog.mode === "hard" ? (
        <p className="mt-2 text-danger">
          {t("operations.resetDialog.hardWarning")}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

/** Edits a commit's message (COMMIT-3, COMMIT-11). */
function Reword({
  path,
  oid,
  label,
  onDone,
}: {
  path: string;
  oid: string;
  label: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [published, setPublished] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([
      ipc.commitDetails(path, oid),
      ipc.opIsPublished(path, oid),
    ]).then(
      ([details, onRemote]) => {
        if (!live) return;
        const [first = "", ...rest] = details.message.split("\n");
        setSummary(first);
        setDescription(rest.join("\n").trim());
        setPublished(onRemote);
        setLoaded(true);
      },
      (thrown: unknown) => {
        if (live) setError(toAppError(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, [path, oid]);
  const submit = () => {
    if (!summary.trim()) return;
    setBusy(true);
    setError(null);
    const message = description.trim()
      ? `${summary.trim()}\n\n${description.trim()}`
      : summary.trim();
    recorded(path, "reword", { commit: shortOid(oid) }, "keep", () =>
      ipc.opReword(path, oid, message),
    ).then(
        () => {
          notifySuccess(t("operations.reworded"));
          onDone();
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
  return (
    <Dialog
      open
      title={t("operations.rewordDialog.title", { commit: label })}
      onClose={onDone}
      onSubmit={submit}
      error={
        error
          ? `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`
          : null
      }
      footer={
        <>
          <Button onClick={onDone}>{t("common.cancel")}</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !loaded || !summary.trim()}
          >
            {t("operations.rewordDialog.submit")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("commit.summary")}
        value={summary}
        onChange={setSummary}
        autoFocus
      />
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">
          {t("commit.description")}
        </span>
        <textarea
          rows={6}
          className="resize-y rounded border border-subtle bg-raised p-2 text-fg outline-none focus:border-accent"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
        />
      </label>
      <p className="text-xs text-muted">{t("operations.rewordDialog.hint")}</p>
      {published ? (
        <p className="text-xs text-caution">
          {t("operations.rewordDialog.published")}
        </p>
      ) : null}
    </Dialog>
  );
}
