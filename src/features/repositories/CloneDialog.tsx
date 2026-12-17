import { Cloud } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/TextField";
import { cloneRepository } from "../../app/repositoryActions";
import { toAppError } from "../../services/ipc";
import { useSettings } from "../../stores/settings";
import { useUi } from "../../stores/ui";
import type { AppError } from "../../types/generated/AppError";
import {
  folderNameProblem,
  joinPath,
  repoNameFromUrl,
} from "../../utils/paths";
import { useBrowse } from "./useBrowse";
import { type PickedProject, ProjectPicker } from "../hosting/ProjectPicker";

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
  // "URL" or a GitLab project (GL-PROJ-4).
  const [source, setSource] = useState<"url" | "account">("url");
  const [picked, setPicked] = useState<PickedProject | null>(null);
  const [protocol, setProtocol] = useState<"https" | "ssh">("https");
  const pick = (next: PickedProject | null, over = protocol) => {
    setPicked(next);
    if (!next) return;
    const project = next.details.project;
    const address =
      over === "ssh" ? project.sshUrlToRepo : project.httpUrlToRepo;
    setUrl(address ?? "");
    setBranch(project.defaultBranch ?? "");
  };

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
    cloneRepository(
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
      wide={source === "account"}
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
      <div
        role="tablist"
        className="flex overflow-hidden rounded border border-subtle text-xs"
      >
        {(["url", "account"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={source === tab}
            className={`flex h-8 flex-1 items-center justify-center gap-1.5 ${source === tab ? "bg-raised text-fg" : "text-muted hover:text-fg"}`}
            onClick={() => {
              setSource(tab);
            }}
          >
            {tab === "account" ? <Cloud size={13} /> : null}
            {t(`dialogs.clone.source.${tab}`)}
          </button>
        ))}
      </div>
      {source === "account" ? (
        <>
          <ProjectPicker
            onPick={(next) => {
              pick(next);
            }}
          />
          {picked ? (
            <div className="flex items-center gap-3 text-xs">
              <span className="text-muted">{t("dialogs.clone.protocol")}</span>
              {(["https", "ssh"] as const).map((p) => (
                <label key={p} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="clone-protocol"
                    checked={protocol === p}
                    onChange={() => {
                      setProtocol(p);
                      pick(picked, p);
                    }}
                  />
                  {p.toUpperCase()}
                </label>
              ))}
              <span className="text-muted">
                {t(`dialogs.clone.protocolHint.${protocol}`)}
              </span>
            </div>
          ) : null}
        </>
      ) : null}
      <TextField
        label={t("dialogs.clone.url")}
        value={url}
        onChange={setUrl}
        placeholder="https://gitlab.com/group/project.git"
        hint={t("dialogs.clone.urlHint")}
        problem={submitted ? problems.url : null}
        autoFocus={source === "url"}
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
      {source === "account" && picked && picked.details.branches.length > 0 ? (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">
            {t("dialogs.clone.branch")}
          </span>
          <select
            className="h-8 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent"
            value={branch}
            onChange={(event) => {
              setBranch(event.target.value);
            }}
          >
            {picked.details.branches.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
                {b.default ? ` (${t("dialogs.clone.default")})` : ""}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <TextField
          label={t("dialogs.clone.branch")}
          value={branch}
          onChange={setBranch}
          placeholder={t("dialogs.clone.branchPlaceholder")}
          monospace
        />
      )}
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
