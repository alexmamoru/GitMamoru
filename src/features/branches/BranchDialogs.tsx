import { recorded } from "../../app/undoActions";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc, toAppError } from "../../services/ipc";
import {
  type BranchDialog,
  useBranchDialogs,
} from "../../stores/branchDialogs";
import { useGraph } from "../../stores/graph";
import { notifySuccess } from "../../stores/notifications";
import { useRepoState } from "../../stores/repoState";
import type { AppError } from "../../types/generated/AppError";
import { shortOid } from "../../utils/git";

function errorText(t: (key: string) => string, error: AppError | null) {
  if (!error) return null;
  return `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`;
}

/** Runs an action, then closes the dialog and refreshes; keeps it open with the error otherwise. */
function useSubmit(path: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const close = useBranchDialogs((state) => state.close);
  const submit = (action: () => Promise<void>, success?: string) => {
    setBusy(true);
    setError(null);
    action()
      .then(
        () => {
          close(path);
          if (success) notifySuccess(success);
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
  return {
    busy,
    error,
    setError,
    submit,
    close: () => {
      close(path);
    },
  };
}

function CreateBranch({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<BranchDialog, { kind: "create" }>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [checkout, setCheckout] = useState(true);
  const { busy, error, submit, close } = useSubmit(path);
  return (
    <Dialog
      open
      title={t("branches.create.title")}
      onClose={close}
      onSubmit={() => {
        if (name.trim())
          submit(
            () =>
              recorded(
                path,
                "branchCreate",
                { name: name.trim() },
                "keep",
                () => ipc.branchCreate(path, name.trim(), dialog.start, checkout),
              ),
            t("branches.created", { name: name.trim() }),
          );
      }}
      error={errorText(t, error)}
      footer={
        <>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !name.trim()}
          >
            {t("branches.create.submit")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("branches.name")}
        value={name}
        onChange={setName}
        autoFocus
        monospace
        placeholder="feature/…"
      />
      <p className="text-xs text-muted">
        {dialog.startLabel
          ? t("branches.create.from", { start: dialog.startLabel })
          : t("branches.create.fromHead")}
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={checkout}
          onChange={(event) => {
            setCheckout(event.target.checked);
          }}
        />
        {t("branches.create.checkout")}
      </label>
    </Dialog>
  );
}

function RenameBranch({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<BranchDialog, { kind: "rename" }>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(dialog.name);
  const { busy, error, submit, close } = useSubmit(path);
  const changed = name.trim() !== "" && name.trim() !== dialog.name;
  return (
    <Dialog
      open
      title={t("branches.rename.title", { name: dialog.name })}
      onClose={close}
      onSubmit={() => {
        if (changed)
          submit(() =>
            recorded(path, "branchRename", { name: name.trim() }, "keep", () =>
              ipc.branchRename(path, dialog.name, name.trim()),
            ),
          );
      }}
      error={errorText(t, error)}
      footer={
        <>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={busy || !changed}>
            {t("branches.rename.submit")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("branches.name")}
        value={name}
        onChange={setName}
        autoFocus
        monospace
      />
      <p className="text-xs text-muted">{t("branches.rename.hint")}</p>
    </Dialog>
  );
}

function DeleteBranch({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<BranchDialog, { kind: "delete" }>;
}) {
  const { t } = useTranslation();
  const open = useBranchDialogs((state) => state.open);
  const { busy, error, submit, close } = useSubmit(path);
  // Git refused a normal delete: ask again, now stating what can be lost.
  if (error?.code === "not_merged" && !dialog.force) {
    return (
      <ConfirmDialog
        title={t("branches.delete.forceTitle", { name: dialog.name })}
        confirmLabel={t("branches.delete.forceConfirm")}
        danger
        busy={busy}
        onCancel={close}
        onConfirm={() => {
          open(path, { ...dialog, force: true });
          submit(
            () =>
              recorded(path, "branchDelete", { name: dialog.name }, "keep", () =>
                ipc.branchDelete(path, dialog.name, true),
              ),
            t("branches.deleted", { name: dialog.name }),
          );
        }}
      >
        {t("branches.delete.forceText")}
      </ConfirmDialog>
    );
  }
  return (
    <ConfirmDialog
      title={t("branches.delete.title", { name: dialog.name })}
      confirmLabel={t("branches.delete.confirm")}
      danger
      busy={busy}
      onCancel={close}
      onConfirm={() => {
        submit(
          () =>
            recorded(path, "branchDelete", { name: dialog.name }, "keep", () =>
              ipc.branchDelete(path, dialog.name, dialog.force),
            ),
          t("branches.deleted", { name: dialog.name }),
        );
      }}
    >
      <p>{t("branches.delete.text")}</p>
      {error && error.code !== "not_merged" ? (
        <p className="mt-2 text-danger">{errorText(t, error)}</p>
      ) : null}
    </ConfirmDialog>
  );
}

function Upstream({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<BranchDialog, { kind: "upstream" }>;
}) {
  const { t } = useTranslation();
  const refs = useGraph((state) => state.graphs[path]?.info?.refs);
  const remotes = useMemo(
    () => (refs ?? []).filter((r) => r.kind === "remote").map((r) => r.name),
    [refs],
  );
  const [choice, setChoice] = useState(
    dialog.current ??
      remotes.find((r) => r.endsWith(`/${dialog.branch}`)) ??
      "",
  );
  const { busy, error, submit, close } = useSubmit(path);
  return (
    <Dialog
      open
      title={t("branches.upstream.title", { name: dialog.branch })}
      onClose={close}
      onSubmit={() => {
        if (choice)
          submit(() => ipc.branchSetUpstream(path, dialog.branch, choice));
      }}
      error={errorText(t, error)}
      footer={
        <>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={busy || !choice}>
            {t("branches.upstream.submit")}
          </Button>
        </>
      }
    >
      <select
        aria-label={t("branches.upstream.label")}
        className="h-8 rounded border border-subtle bg-raised px-2 text-fg"
        value={choice}
        onChange={(event) => {
          setChoice(event.target.value);
        }}
      >
        <option value="" disabled>
          {t("branches.upstream.choose")}
        </option>
        {remotes.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {remotes.length === 0 ? (
        <p className="text-xs text-muted">{t("branches.upstream.none")}</p>
      ) : null}
    </Dialog>
  );
}

function Detach({
  path,
  dialog,
}: {
  path: string;
  dialog: Extract<BranchDialog, { kind: "detach" }>;
}) {
  const { t } = useTranslation();
  const { busy, error, submit, close } = useSubmit(path);
  return (
    <ConfirmDialog
      title={t("branches.detach.title", { oid: shortOid(dialog.oid) })}
      confirmLabel={t("branches.detach.confirm")}
      busy={busy}
      onCancel={close}
      onConfirm={() => {
        submit(() =>
          recorded(
            path,
            "detach",
            { commit: shortOid(dialog.oid) },
            "keep",
            () => ipc.branchCheckoutDetached(path, dialog.oid),
          ),
        );
      }}
    >
      <p>{t("branches.detach.text")}</p>
      {error ? <p className="mt-2 text-danger">{errorText(t, error)}</p> : null}
    </ConfirmDialog>
  );
}

/** Shows the branch dialog requested for this repository, if any. */
export function BranchDialogs({ path }: { path: string }) {
  const dialog = useBranchDialogs((state) => state.dialogs[path]);
  if (!dialog) return null;
  switch (dialog.kind) {
    case "create":
      return <CreateBranch path={path} dialog={dialog} />;
    case "rename":
      return <RenameBranch path={path} dialog={dialog} />;
    case "delete":
      return <DeleteBranch path={path} dialog={dialog} />;
    case "upstream":
      return <Upstream path={path} dialog={dialog} />;
    case "detach":
      return <Detach path={path} dialog={dialog} />;
  }
}
