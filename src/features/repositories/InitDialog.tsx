import { useState } from "react";
import { useTranslation } from "react-i18next";

import { initRepository } from "../../app/repositoryActions";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { toAppError } from "../../services/ipc";
import { useSettings } from "../../stores/settings";
import { useUi } from "../../stores/ui";
import type { AppError } from "../../types/generated/AppError";
import { useBrowse } from "./useBrowse";

function InitForm({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const defaultDirectory = useSettings((state) => state.defaultDirectory);
  const [directory, setDirectory] = useState(
    defaultDirectory ? `${defaultDirectory.replace(/\/+$/, "")}/` : "",
  );
  const defaultBranch = useSettings((state) => state.defaultBranch);
  const [branch, setBranch] = useState(defaultBranch);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const browse = useBrowse(setDirectory);

  const trimmed = directory.trim().replace(/(.)\/+$/, "$1");
  const problem =
    trimmed.startsWith("/") && trimmed !== "/"
      ? null
      : t("dialogs.directoryRequired");

  const submit = () => {
    setSubmitted(true);
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    initRepository(trimmed, branch.trim() || null).then(
      onClose,
      (thrown: unknown) => {
        setError(toAppError(thrown));
        setBusy(false);
      },
    );
  };

  return (
    <Dialog
      open
      title={t("dialogs.init.title")}
      onClose={onClose}
      onSubmit={submit}
      error={
        error
          ? `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`
          : null
      }
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || (submitted && problem !== null)}
          >
            {t("dialogs.init.submit")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("dialogs.init.directory")}
        value={directory}
        onChange={setDirectory}
        hint={t("dialogs.init.directoryHint")}
        problem={submitted ? problem : null}
        autoFocus
        monospace
        addon={
          <Button
            className="border border-subtle"
            onClick={() => {
              browse(t("dialogs.init.directory"), trimmed || defaultDirectory);
            }}
          >
            {t("dialogs.browse")}
          </Button>
        }
      />
      <TextField
        label={t("dialogs.init.branch")}
        value={branch}
        onChange={setBranch}
        placeholder={t("dialogs.init.branchPlaceholder")}
        monospace
      />
    </Dialog>
  );
}

export function InitDialog() {
  const open = useUi((state) => state.dialog === "init");
  const close = () => {
    useUi.getState().openDialog(null);
  };
  return open ? <InitForm onClose={close} /> : null;
}
