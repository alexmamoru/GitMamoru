import { useState } from "react";
import { useTranslation } from "react-i18next";

import { syncActions } from "../../app/syncActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc, toAppError } from "../../services/ipc";
import { notifySuccess } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import { type SyncDialog, useSyncDialogs } from "../../stores/syncDialogs";
import type { AppError } from "../../types/generated/AppError";

function errorText(t: (key: string) => string, error: AppError | null) {
  if (!error) return null;
  return `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`;
}

function useClose(path: string) {
  const close = useSyncDialogs((state) => state.close);
  return () => {
    close(path);
  };
}

function PushTarget({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<SyncDialog, { kind: "push" }>;
}) {
  const { t } = useTranslation();
  const close = useClose(path);
  const remotes = useRepoState((state) => state.repos[path]?.remotes) ?? [];
  const names = remotes.map((r) => r.name);
  const [remote, setRemote] = useState(
    names.includes("origin") ? "origin" : (names[0] ?? ""),
  );
  const [target, setTarget] = useState(dialog.branch);
  const [track, setTrack] = useState(true);
  const valid = remote !== "" && target.trim() !== "";
  return (
    <Dialog
      open
      title={t("sync.pushDialog.title", { branch: dialog.branch })}
      onClose={close}
      onSubmit={() => {
        if (!valid) return;
        close();
        void syncActions.pushRequest(path, {
          remote,
          branch: dialog.branch,
          remoteBranch: target.trim(),
          setUpstream: track,
          force: false,
          lease: null,
        });
      }}
      footer={
        <>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={!valid}>
            {t("toolbar.push")}
          </Button>
        </>
      }
    >
      <p className="text-xs text-muted">{t("sync.pushDialog.text")}</p>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted">
        {t("sync.pushDialog.remote")}
        <select
          className="h-8 rounded border border-subtle bg-raised px-2 text-sm font-normal text-fg"
          value={remote}
          onChange={(event) => {
            setRemote(event.target.value);
          }}
        >
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <TextField
        label={t("sync.pushDialog.branch")}
        value={target}
        onChange={setTarget}
        monospace
        autoFocus
      />
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={track}
          onChange={(event) => {
            setTrack(event.target.checked);
          }}
        />
        {t("sync.pushDialog.track")}
      </label>
    </Dialog>
  );
}

function Rejected({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<SyncDialog, { kind: "rejected" }>;
}) {
  const { t } = useTranslation();
  const close = useClose(path);
  const target = `${dialog.request.remote}/${dialog.request.remoteBranch ?? dialog.request.branch}`;
  return (
    <Dialog
      open
      title={t("sync.rejected.title", { target })}
      onClose={close}
      onSubmit={() => {
        close();
        void syncActions.pull(path);
      }}
      footer={
        <>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button
            variant="danger"
            onClick={() => {
              close();
              void syncActions.pushRequest(path, {
                ...dialog.request,
                force: true,
              });
            }}
          >
            {t("sync.rejected.force")}
          </Button>
          <Button type="submit" variant="primary">
            {t("sync.rejected.pull")}
          </Button>
        </>
      }
    >
      <p>{t("sync.rejected.text")}</p>
      <p className="text-xs text-muted">{t("sync.rejected.forceText")}</p>
    </Dialog>
  );
}

function EditRemote({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<SyncDialog, { kind: "remote" }>;
}) {
  const { t } = useTranslation();
  const close = useClose(path);
  const existing = useRepoState((state) =>
    state.repos[path]?.remotes?.find((r) => r.name === dialog.name),
  );
  const initial = {
    name:
      dialog.name ??
      (useRepoState.getState().repos[path]?.remotes?.length ? "" : "origin"),
    url: existing?.fetchUrl ?? "",
    pushUrl: existing?.pushUrl ?? "",
  };
  const [name, setName] = useState(initial.name);
  const [url, setUrl] = useState(initial.url);
  const [pushUrl, setPushUrl] = useState(initial.pushUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const adding = dialog.name === null;
  const valid = name.trim() !== "" && url.trim() !== "";

  const save = async () => {
    const newName = name.trim();
    if (adding) {
      await ipc.remoteAdd(path, newName, url.trim());
    } else {
      if (dialog.name !== null && newName !== dialog.name)
        await ipc.remoteRename(path, dialog.name, newName);
      // URLs are shown with credentials masked: only write the ones the user changed.
      if (url !== initial.url)
        await ipc.remoteSetUrl(path, newName, url.trim(), false);
    }
    if (pushUrl !== initial.pushUrl)
      await ipc.remoteSetUrl(path, newName, pushUrl.trim(), true);
    return newName;
  };

  return (
    <Dialog
      open
      title={
        adding
          ? t("sync.remote.addTitle")
          : t("sync.remote.editTitle", { name: dialog.name })
      }
      onClose={close}
      onSubmit={() => {
        if (!valid) return;
        setBusy(true);
        setError(null);
        save()
          .then(
            (saved) => {
              close();
              if (adding) {
                notifySuccess(t("sync.remote.added", { name: saved }));
                void syncActions.fetch(path, saved);
              }
            },
            (thrown: unknown) => {
              setError(toAppError(thrown));
            },
          )
          .finally(() => {
            setBusy(false);
            void useRepoState.getState().refresh(path);
          });
      }}
      error={errorText(t, error)}
      footer={
        <>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={busy || !valid}>
            {adding ? t("sync.remote.add") : t("common.save")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("sync.remote.name")}
        value={name}
        onChange={setName}
        monospace
        autoFocus={adding}
      />
      <TextField
        label={t("sync.remote.url")}
        value={url}
        onChange={setUrl}
        monospace
        placeholder="git@gitlab.com:group/project.git"
      />
      <TextField
        label={t("sync.remote.pushUrl")}
        value={pushUrl}
        onChange={setPushUrl}
        monospace
        hint={t("sync.remote.pushUrlHint")}
      />
    </Dialog>
  );
}

function RemoveRemote({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<SyncDialog, { kind: "removeRemote" }>;
}) {
  const { t } = useTranslation();
  const close = useClose(path);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  return (
    <ConfirmDialog
      title={t("sync.remote.removeTitle", { name: dialog.name })}
      confirmLabel={t("sync.remote.remove")}
      danger
      busy={busy}
      onCancel={close}
      onConfirm={() => {
        setBusy(true);
        ipc
          .remoteRemove(path, dialog.name)
          .then(close, (thrown: unknown) => {
            setError(toAppError(thrown));
          })
          .finally(() => {
            setBusy(false);
            void useRepoState.getState().refresh(path);
          });
      }}
    >
      <p>{t("sync.remote.removeText")}</p>
      {error ? <p className="mt-2 text-danger">{errorText(t, error)}</p> : null}
    </ConfirmDialog>
  );
}

function DeleteRemoteBranch({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<SyncDialog, { kind: "deleteRemoteBranch" }>;
}) {
  const { t } = useTranslation();
  const close = useClose(path);
  return (
    <ConfirmDialog
      title={t("sync.deleteRemote.title", {
        name: `${dialog.remote}/${dialog.branch}`,
      })}
      confirmLabel={t("sync.deleteRemote.confirm")}
      danger
      onCancel={close}
      onConfirm={() => {
        close();
        void syncActions.deleteRemoteBranch(path, dialog.remote, dialog.branch);
      }}
    >
      <p>{t("sync.deleteRemote.text", { remote: dialog.remote })}</p>
    </ConfirmDialog>
  );
}

/** Shows the remote dialog requested for this repository, if any. */
export function SyncDialogs({ path }: { path: string }) {
  const dialog = useSyncDialogs((state) => state.dialogs[path]);
  if (!dialog) return null;
  switch (dialog.kind) {
    case "push":
      return <PushTarget path={path} dialog={dialog} />;
    case "rejected":
      return <Rejected path={path} dialog={dialog} />;
    case "remote":
      return <EditRemote key={dialog.name ?? ""} path={path} dialog={dialog} />;
    case "removeRemote":
      return <RemoveRemote path={path} dialog={dialog} />;
    case "deleteRemoteBranch":
      return <DeleteRemoteBranch path={path} dialog={dialog} />;
  }
}
