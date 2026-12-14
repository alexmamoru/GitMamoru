import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { ipc, toAppError } from "../../services/ipc";
import { useSettings } from "../../stores/settings";
import { useUi } from "../../stores/ui";
import type { AppError } from "../../types/generated/AppError";
import {
  folderNameProblem,
  joinPath,
  repoNameFromUrl,
} from "../../utils/paths";
import { useBrowse } from "./useBrowse";

function CloneForm({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const defaultDirectory = useSettings((state) => state.defaultDirectory);
  const [url, setUrl] = useState("");
  const [parent, setParent] = useState(defaultDirectory ?? "");
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [branch, setBranch] = useState("");
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const browse = useBrowse(setParent);

  const folder = nameEdited ? name : repoNameFromUrl(url);
  const problems = {
    url: url.trim() === "" ? t("dialogs.clone.urlRequired") : null,
    parent: parent.trim().startsWith("/")
      ? null
      : t("dialogs.directoryRequired"),
    name: folderNameProblem(folder) ? t("dialogs.clone.nameInvalid") : null,
  };
  const valid = !problems.url && !problems.parent && !problems.name;

  const submit = () => {
    setSubmitted(true);
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    ipc
      .repoClone(
        url.trim(),
        joinPath(parent.trim(), folder),
        branch.trim() || null,
      )
      .then(
        () => {
          // Progress continues in the status bar.
          onClose();
        },
        (thrown: unknown) => {
          setError(toAppError(thrown));
          setBusy(false);
        },
      );
  };

  return (
    <Dialog
      open
      title={t("dialogs.clone.title")}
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
            disabled={busy || (submitted && !valid)}
          >
            {t("dialogs.clone.submit")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("dialogs.clone.url")}
        value={url}
        onChange={setUrl}
        placeholder="https://gitlab.com/group/project.git"
        hint={t("dialogs.clone.urlHint")}
        problem={submitted ? problems.url : null}
        autoFocus
        monospace
      />
      <TextField
        label={t("dialogs.clone.parent")}
        value={parent}
        onChange={setParent}
        placeholder="/home/…/projects"
        problem={submitted ? problems.parent : null}
        monospace
        addon={
          <Button
            className="border border-subtle"
            onClick={() => {
              browse(t("dialogs.clone.parent"), parent || defaultDirectory);
            }}
          >
            {t("dialogs.browse")}
          </Button>
        }
      />
      <TextField
        label={t("dialogs.clone.name")}
        value={folder}
        onChange={(value) => {
          setName(value);
          setNameEdited(true);
        }}
        hint={parent && folder ? joinPath(parent, folder) : undefined}
        problem={submitted ? problems.name : null}
        monospace
      />
      <TextField
        label={t("dialogs.clone.branch")}
        value={branch}
        onChange={setBranch}
        placeholder={t("dialogs.clone.branchPlaceholder")}
        monospace
      />
    </Dialog>
  );
}

export function CloneDialog() {
  const open = useUi((state) => state.dialog === "clone");
  const close = () => {
    useUi.getState().openDialog(null);
  };
  // Mounting the form only while open resets its fields every time.
  return open ? <CloneForm onClose={close} /> : null;
}
