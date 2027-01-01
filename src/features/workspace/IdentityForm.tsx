import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { TextField } from "../../components/ui/TextField";
import { ipc, toAppError } from "../../services/ipc";
import { notifySuccess } from "../../stores/notifications";
import type { AppError } from "../../types/generated/AppError";
import type { Identity } from "../../types/generated/Identity";
import { errorText } from "../../i18n/errorText";

interface IdentityFormProps {
  /** Repository root for a repository-specific identity; `null` for the global one. */
  path: string | null;
}

/** Edits `user.name` / `user.email` in one scope (REPO-12, SET-4). */
export function IdentityForm({ path }: IdentityFormProps) {
  const { t } = useTranslation();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const scope = path === null ? "global" : "local";

  useEffect(() => {
    let cancelled = false;
    ipc.identityGet(path).then(
      (loaded) => {
        if (cancelled) return;
        setIdentity(loaded);
        // Only values set in this scope are editable here; inherited ones are shown as hints.
        setName(loaded.name?.scope === scope ? loaded.name.value : "");
        setEmail(loaded.email?.scope === scope ? loaded.email.value : "");
      },
      (thrown: unknown) => {
        if (!cancelled) setError(toAppError(thrown));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [path, scope]);

  const inherited = (value: Identity["name"]) =>
    value && value.scope !== scope
      ? t("identity.inherited", { value: value.value, scope: value.scope })
      : undefined;

  const save = () => {
    setBusy(true);
    setError(null);
    ipc
      .identitySet(path, name, email)
      .then(() => ipc.identityGet(path))
      .then(
        (saved) => {
          setIdentity(saved);
          notifySuccess(t("identity.saved"));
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
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p className="text-xs text-muted">{t(`identity.hint.${scope}`)}</p>
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t("identity.name")}
          value={name}
          onChange={setName}
          placeholder={identity?.name?.value}
          hint={inherited(identity?.name ?? null)}
        />
        <TextField
          label={t("identity.email")}
          value={email}
          onChange={setEmail}
          placeholder={identity?.email?.value}
          hint={inherited(identity?.email ?? null)}
        />
      </div>
      {error ? (
        <p role="alert" className="select-text text-xs text-danger">
          {errorText(error)}
        </p>
      ) : null}
      <div>
        <Button
          type="submit"
          variant="primary"
          disabled={busy || identity === null}
        >
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}
