import { useState } from "react";
import { useTranslation } from "react-i18next";

import { operationActions } from "../../app/operationActions";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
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
