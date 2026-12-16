import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { dateLocale } from "../../utils/time";

import { tagActions } from "../../app/tagActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc, toAppError } from "../../services/ipc";
import { useRepoState } from "../../stores/repoState";
import { type TagDialog, useTagDialogs } from "../../stores/tagDialogs";
import type { AppError } from "../../types/generated/AppError";
import type { TagDetails } from "../../types/generated/TagDetails";
import { shortOid } from "../../utils/git";

function CreateTag({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<TagDialog, { kind: "create" }>;
}) {
  const { t } = useTranslation();
  const close = useTagDialogs((state) => state.close);
  const remotes = useRepoState((state) => state.repos[path]?.remotes ?? []);
  const [name, setName] = useState("");
  const [annotated, setAnnotated] = useState(false);
  const [message, setMessage] = useState("");
  const [push, setPush] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const remote = remotes[0]?.name ?? null;
  const ready = name.trim() !== "" && (!annotated || message.trim() !== "");
  const submit = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const tag = name.trim();
    tagActions
      .create(path, {
        name: tag,
        target: dialog.target,
        message: annotated ? message : null,
      })
      .then(
        () => {
          close(path);
          if (push && remote) void tagActions.push(path, remote, tag);
        },
        (thrown: unknown) => {
          setError(toAppError(thrown));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Dialog
      open
      title={t("tags.create.title")}
      onClose={() => {
        close(path);
      }}
      onSubmit={submit}
      error={
        error
          ? `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`
          : null
      }
      footer={
        <>
          <Button
            onClick={() => {
              close(path);
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !ready}>
            {t("tags.create.submit")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("tags.name")}
        value={name}
        onChange={setName}
        autoFocus
        monospace
        placeholder="v1.0.0"
      />
      <p className="text-xs text-muted">
        {t("tags.create.at", { target: dialog.targetLabel })}
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={annotated}
          onChange={(event) => {
            setAnnotated(event.target.checked);
          }}
        />
        {t("tags.create.annotated")}
      </label>
      {annotated ? (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            {t("tags.create.message")}
          </span>
          <textarea
            rows={4}
            className="resize-y rounded border border-subtle bg-raised p-2 text-fg outline-none focus:border-accent"
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
            }}
          />
        </label>
      ) : (
        <p className="text-xs text-muted">{t("tags.create.lightweightHint")}</p>
      )}
      {remote ? (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={push}
            onChange={(event) => {
              setPush(event.target.checked);
            }}
          />
          {t("tags.create.push", { remote })}
        </label>
      ) : null}
    </Dialog>
  );
}

function Details({ path, name }: { path: string; name: string }) {
  const { t } = useTranslation();
  const close = useTagDialogs((state) => state.close);
  const [details, setDetails] = useState<TagDetails | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  useEffect(() => {
    ipc.tagDetails(path, name).then(setDetails, (thrown: unknown) => {
      setError(toAppError(thrown));
    });
  }, [path, name]);
  return (
    <Dialog
      open
      title={t("tags.details.title", { name })}
      onClose={() => {
        close(path);
      }}
      onSubmit={() => {
        close(path);
      }}
      error={error ? t(`errors.${error.code}`) : null}
      footer={
        <Button type="submit" variant="primary">
          {t("common.dismiss")}
        </Button>
      }
    >
      {details ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
          <dt className="text-muted">{t("tags.details.kind")}</dt>
          <dd>
            {details.annotated
              ? t("tags.details.annotated")
              : t("tags.details.lightweight")}
          </dd>
          <dt className="text-muted">{t("tags.details.commit")}</dt>
          <dd className="select-text font-mono">{shortOid(details.target)}</dd>
          {details.annotated ? (
            <>
              <dt className="text-muted">{t("tags.details.tagger")}</dt>
              <dd className="select-text">
                {details.taggerName}{" "}
                {details.taggerEmail ? `<${details.taggerEmail}>` : ""}
              </dd>
              <dt className="text-muted">{t("tags.details.date")}</dt>
              <dd>
                {details.taggerTime
                  ? new Date(details.taggerTime * 1000).toLocaleString(
                      dateLocale(i18n.language),
                    )
                  : ""}
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {details?.message ? (
        <pre className="max-h-48 select-text overflow-auto whitespace-pre-wrap rounded bg-raised p-2 text-xs">
          {details.message}
        </pre>
      ) : null}
    </Dialog>
  );
}

/** The tag dialog open for this repository, if any. */
export function TagDialogs({ path }: { path: string }) {
  const { t } = useTranslation();
  const dialog = useTagDialogs((state) => state.dialogs[path]);
  const close = useTagDialogs((state) => state.close);
  if (!dialog) return null;
  const done = () => {
    close(path);
  };
  switch (dialog.kind) {
    case "create":
      return <CreateTag path={path} dialog={dialog} />;
    case "details":
      return <Details path={path} name={dialog.name} />;
    case "delete":
      return (
        <ConfirmDialog
          title={t("tags.delete.title", { name: dialog.name })}
          confirmLabel={t("tags.delete.confirm")}
          danger
          onConfirm={() => {
            done();
            void tagActions.delete(path, dialog.name);
          }}
          onCancel={done}
        >
          <p>{t("tags.delete.text")}</p>
        </ConfirmDialog>
      );
    case "deleteRemote":
      return (
        <ConfirmDialog
          title={t("tags.deleteRemote.title", {
            name: dialog.name,
            remote: dialog.remote,
          })}
          confirmLabel={t("tags.deleteRemote.confirm")}
          danger
          onConfirm={() => {
            done();
            void tagActions.deleteRemote(path, dialog.remote, dialog.name);
          }}
          onCancel={done}
        >
          <p>{t("tags.deleteRemote.text", { remote: dialog.remote })}</p>
        </ConfirmDialog>
      );
  }
}
