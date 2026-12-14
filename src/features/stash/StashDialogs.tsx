import { useState } from "react";
import { useTranslation } from "react-i18next";

import { stashActions, stashName } from "../../app/stashActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { type StashDialog, useStashDialogs } from "../../stores/stashDialogs";

function CreateStash({ path, paths }: { path: string; paths: string[] }) {
  const { t } = useTranslation();
  const close = useStashDialogs((state) => state.close);
  const [message, setMessage] = useState("");
  const [untracked, setUntracked] = useState(true);
  const [busy, setBusy] = useState(false);
  const submit = () => {
    setBusy(true);
    void stashActions
      .push(path, {
        message: message.trim() || null,
        includeUntracked: untracked,
        paths,
      })
      .then((done) => {
        setBusy(false);
        if (done) close(path);
      });
  };
  return (
    <Dialog
      open
      title={
        paths.length > 0
          ? t("stash.dialog.titleFiles", { count: paths.length })
          : t("stash.dialog.title")
      }
      onClose={() => {
        close(path);
      }}
      onSubmit={submit}
      footer={
        <>
          <Button
            onClick={() => {
              close(path);
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {t("stash.dialog.submit")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("stash.dialog.message")}
        value={message}
        onChange={setMessage}
        autoFocus
        placeholder={t("stash.dialog.messagePlaceholder")}
      />
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={untracked}
          onChange={(event) => {
            setUntracked(event.target.checked);
          }}
        />
        {t("stash.dialog.untracked")}
      </label>
      {paths.length > 0 ? (
        <ul className="max-h-32 overflow-y-auto font-mono text-xs text-muted">
          {paths.slice(0, 50).map((file) => (
            <li key={file} className="truncate">
              {file}
            </li>
          ))}
          {paths.length > 50 ? <li>… {paths.length - 50}</li> : null}
        </ul>
      ) : (
        <p className="text-xs text-muted">{t("stash.dialog.allChanges")}</p>
      )}
    </Dialog>
  );
}

function DropStash({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<StashDialog, { kind: "drop" }>;
}) {
  const { t } = useTranslation();
  const close = useStashDialogs((state) => state.close);
  const [busy, setBusy] = useState(false);
  return (
    <ConfirmDialog
      title={t("stash.drop.title", { name: stashName(dialog.entry) })}
      confirmLabel={t("stash.drop.confirm")}
      danger
      busy={busy}
      onConfirm={() => {
        setBusy(true);
        void stashActions.drop(path, dialog.entry).finally(() => {
          setBusy(false);
          close(path);
        });
      }}
      onCancel={() => {
        close(path);
      }}
    >
      <p>{t("stash.drop.text")}</p>
    </ConfirmDialog>
  );
}

/** The stash dialog open for this repository, if any. */
export function StashDialogs({ path }: { path: string }) {
  const dialog = useStashDialogs((state) => state.dialogs[path]);
  if (!dialog) return null;
  if (dialog.kind === "create")
    return <CreateStash path={path} paths={dialog.paths} />;
  return <DropStash path={path} dialog={dialog} />;
}
