import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { TextField } from "../../components/ui/TextField";
import { restoreTabs } from "../../app/repositoryActions";
import { toAppError } from "../../services/ipc";
import { useGit } from "../../stores/git";
import { useSettings } from "../../stores/settings";
import type { AppError } from "../../types/generated/AppError";
import { IdentityForm } from "../workspace/IdentityForm";
import { useBrowse } from "../repositories/useBrowse";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-subtle py-4">
      <span className="font-medium">{label}</span>
      {children}
    </div>
  );
}

function ErrorText({ error }: { error: AppError | null }) {
  const { t } = useTranslation();
  if (!error) return null;
  return (
    <p role="alert" className="select-text text-xs text-danger">
      {t(`errors.${error.code}`)} {error.detail}
    </p>
  );
}

function Executable() {
  const { t } = useTranslation();
  const { state, configure } = useGit();
  const [path, setPath] = useState("");
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = (executable: string | null) => {
    setBusy(true);
    setError(null);
    configure(executable)
      .then(
        () => {
          setPath("");
          // The session could not be restored at start without Git.
          void restoreTabs();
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
    <Field label={t("settings.git.executable")}>
      {state.status === "ready" ? (
        <p className="select-text text-xs text-muted">
          {t("settings.git.current", {
            path: state.info.executable,
            version: state.info.version,
          })}
          {" · "}
          {state.info.lfsVersion
            ? t("settings.git.lfs", { version: state.info.lfsVersion })
            : t("settings.git.noLfs")}
        </p>
      ) : state.status === "error" ? (
        <ErrorText error={state.error} />
      ) : null}
      <TextField
        label={t("settings.git.customPath")}
        value={path}
        onChange={setPath}
        placeholder="/usr/bin/git"
        hint={t("settings.git.customHint")}
        monospace
        addon={
          <>
            <Button
              className="border border-subtle"
              disabled={busy || path.trim() === ""}
              onClick={() => {
                apply(path);
              }}
            >
              {t("settings.git.apply")}
            </Button>
            <Button
              className="border border-subtle"
              disabled={busy}
              onClick={() => {
                apply(null);
              }}
            >
              {t("settings.git.usePath")}
            </Button>
          </>
        }
      />
      <ErrorText error={error} />
    </Field>
  );
}

function DefaultDirectory() {
  const { t } = useTranslation();
  const { defaultDirectory, update } = useSettings();
  const [value, setValue] = useState(defaultDirectory ?? "");
  const trimmed = value.trim();
  const problem =
    trimmed === "" || trimmed.startsWith("/")
      ? null
      : t("dialogs.directoryRequired");
  const save = (directory: string) => {
    update({
      defaultDirectory: directory.trim() === "" ? null : directory.trim(),
    });
  };
  const browse = useBrowse((picked) => {
    setValue(picked);
    save(picked);
  });

  return (
    <Field label={t("settings.git.defaultDirectory")}>
      <TextField
        label={t("settings.git.defaultDirectoryLabel")}
        value={value}
        onChange={setValue}
        hint={t("settings.git.defaultDirectoryHint")}
        problem={problem}
        monospace
        addon={
          <>
            <Button
              className="border border-subtle"
              onClick={() => {
                browse(t("settings.git.defaultDirectory"), defaultDirectory);
              }}
            >
              {t("dialogs.browse")}
            </Button>
            <Button
              className="border border-subtle"
              disabled={
                problem !== null || trimmed === (defaultDirectory ?? "")
              }
              onClick={() => {
                save(value);
              }}
            >
              {t("common.save")}
            </Button>
          </>
        }
      />
    </Field>
  );
}

/** Settings of the Git executable, the global identity and the default directory (SET-2..4). */
export function GitSettings() {
  const { t } = useTranslation();
  const ready = useGit((store) => store.state.status === "ready");
  return (
    <>
      <Executable />
      <Field label={t("settings.git.identity")}>
        {ready ? (
          <IdentityForm path={null} />
        ) : (
          <p className="text-muted">{t("git.unavailable")}</p>
        )}
      </Field>
      <DefaultDirectory />
    </>
  );
}
