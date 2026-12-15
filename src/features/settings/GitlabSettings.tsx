/**
 * Settings > Integrations > GitLab (SET-9, GL-ACC-1..8, GL-SEC-9): accounts on
 * GitLab.com and self-hosted instances, each with its state. A token is typed
 * once, checked against the instance and kept in the Secret Service.
 */
import { CheckCircle2, ExternalLink, Loader2, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { ipc, toAppError } from "../../services/ipc";
import { tokenPageUrl, useGitlab } from "../../stores/gitlab";
import { notifySuccess } from "../../stores/notifications";
import type { Account } from "../../types/generated/Account";
import type { AppError } from "../../types/generated/AppError";
import { identiconImage } from "../commit-graph/avatar";

const DEFAULT_INSTANCE = "https://gitlab.com";

function errorText(t: (key: string) => string, error: AppError) {
  return `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`;
}

function Avatar({ seed }: { seed: string }) {
  const src = useMemo(() => identiconImage(seed, 80).toDataURL(), [seed]);
  return (
    <img
      src={src}
      alt=""
      width={40}
      height={40}
      className="shrink-0 rounded"
      style={{ imageRendering: "pixelated" }}
    />
  );
}

/** Adding an account, or a new token for one (GL-ACC-1, 3, 4, 6). */
function AccountForm({
  account,
  onDone,
}: {
  account: Account | null;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const keyring = useGitlab((state) => state.keyring);
  const add = useGitlab((state) => state.add);
  const [instance, setInstance] = useState(
    account?.instanceUrl ?? DEFAULT_INSTANCE,
  );
  const [token, setToken] = useState("");
  const [sessionOnly, setSessionOnly] = useState(keyring === false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const submit = () => {
    if (!token.trim() || busy) return;
    setBusy(true);
    setError(null);
    add(instance, token, sessionOnly)
      .then(
        (saved) => {
          setToken("");
          notifySuccess(
            t("gitlab.connected", {
              user: saved.username,
              instance: saved.instanceUrl,
            }),
          );
          onDone();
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
      className="flex flex-col gap-3 rounded border border-subtle bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h3 className="font-medium">
        {account
          ? t("gitlab.newTokenFor", { user: account.username })
          : t("gitlab.addAccount")}
      </h3>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">
          {t("gitlab.instance")}
        </span>
        <input
          className="h-8 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent disabled:opacity-60"
          value={instance}
          disabled={account !== null}
          spellCheck={false}
          onChange={(event) => {
            setInstance(event.target.value);
          }}
        />
        <span className="text-xs text-muted">{t("gitlab.instanceHint")}</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">
          {t("gitlab.token")}
        </span>
        <span className="flex gap-2">
          <input
            type="password"
            autoComplete="off"
            className="h-8 min-w-0 flex-1 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent"
            value={token}
            placeholder="glpat-…"
            spellCheck={false}
            onChange={(event) => {
              setToken(event.target.value);
            }}
          />
          <Button
            className="h-8 border border-subtle"
            onClick={() => void ipc.openUrl(tokenPageUrl(instance))}
          >
            <ExternalLink size={13} />
            {t("gitlab.createToken")}
          </Button>
        </span>
        <span className="text-xs text-muted">{t("gitlab.tokenHint")}</span>
      </label>
      {keyring === false ? (
        <p className="rounded border border-caution/60 bg-caution/10 p-2 text-xs text-caution">
          {t("gitlab.noKeyring")}
        </p>
      ) : null}
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={sessionOnly}
          disabled={keyring === false}
          onChange={(event) => {
            setSessionOnly(event.target.checked);
          }}
        />
        {t("gitlab.sessionOnly")}
      </label>
      {error ? (
        <p role="alert" className="select-text text-xs text-danger">
          {errorText(t, error)}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{t("common.cancel")}</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={busy || !token.trim()}
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : null}
          {t("gitlab.connect")}
        </Button>
      </div>
    </form>
  );
}

function AccountCard({
  account,
  onNewToken,
  onRemove,
}: {
  account: Account;
  onNewToken: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const status = useGitlab((state) => state.status[account.id]);
  const check = useGitlab((state) => state.check);
  const state = status?.state;
  return (
    <li className="flex flex-col gap-2 rounded border border-subtle bg-surface p-3">
      <div className="flex items-center gap-3">
        <Avatar seed={`${account.instanceUrl}/${account.username}`} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">
            {account.displayName ?? account.username}
          </span>
          <span className="truncate text-xs text-muted">
            {account.username} · {account.instanceUrl}
          </span>
        </div>
        <span className="flex shrink-0 items-center gap-1.5 text-sm">
          {status === undefined ? (
            <Loader2 size={15} className="animate-spin text-muted" />
          ) : state === "connected" ? (
            <>
              <CheckCircle2 size={16} className="text-success" />
              <span className="text-success">{t("gitlab.state.connected")}</span>
            </>
          ) : (
            <>
              <XCircle size={16} className="text-danger" />
              <span className="text-danger">{t(`gitlab.state.${state}`)}</span>
            </>
          )}
        </span>
        <Button className="h-7 border border-subtle" onClick={onNewToken}>
          {t("gitlab.newToken")}
        </Button>
        <Button
          className="h-7 border border-danger/60 text-danger"
          onClick={onRemove}
        >
          {t("gitlab.remove")}
        </Button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 pl-[52px] text-xs text-muted">
        <span>
          {account.storage === "keyring"
            ? t("gitlab.storedInKeyring")
            : t("gitlab.storedInSession")}
        </span>
        {status?.state === "connected" && status.token ? (
          <>
            <span>
              {t("gitlab.tokenName", { name: status.token.name })}
            </span>
            <span>
              {status.token.expiresAt
                ? t("gitlab.expires", { date: status.token.expiresAt })
                : t("gitlab.noExpiry")}
            </span>
            <span>{t("gitlab.scopes", { scopes: status.token.scopes.join(", ") })}</span>
          </>
        ) : null}
        {status?.state === "connected" && status.missingScope ? (
          <span className="text-caution">{t("gitlab.missingScope")}</span>
        ) : null}
        {status?.state === "unreachable" ? (
          <span className="select-text">{status.message}</span>
        ) : null}
        {status !== undefined ? (
          <button
            type="button"
            className="text-accent hover:underline"
            onClick={() => void check(account.id)}
          >
            {t("gitlab.checkAgain")}
          </button>
        ) : null}
      </div>
    </li>
  );
}

export function GitlabSettings() {
  const { t } = useTranslation();
  const accounts = useGitlab((state) => state.accounts);
  const load = useGitlab((state) => state.load);
  const remove = useGitlab((state) => state.remove);
  const [form, setForm] = useState<{ account: Account | null } | null>(null);
  const [removing, setRemoving] = useState<Account | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4 py-3">
      <p className="text-muted">{t("gitlab.intro")}</p>
      {accounts.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {accounts.map((account) => (
            <AccountCard
              key={account.id}
              account={account}
              onNewToken={() => {
                setForm({ account });
              }}
              onRemove={() => {
                setRemoving(account);
              }}
            />
          ))}
        </ul>
      ) : null}
      {form ? (
        <AccountForm
          key={form.account?.id ?? "new"}
          account={form.account}
          onDone={() => {
            setForm(null);
          }}
        />
      ) : (
        <Button
          className="self-start border border-subtle"
          onClick={() => {
            setForm({ account: null });
          }}
        >
          {t("gitlab.addAccount")}
        </Button>
      )}
      <p className="text-xs text-muted">{t("gitlab.privacy")}</p>
      {removing ? (
        <ConfirmDialog
          title={t("gitlab.removeTitle", {
            user: removing.username,
            instance: removing.instanceUrl,
          })}
          confirmLabel={t("gitlab.remove")}
          danger
          onCancel={() => {
            setRemoving(null);
          }}
          onConfirm={() => {
            void remove(removing.id).then(() => {
              setRemoving(null);
            });
          }}
        >
          <p>{t("gitlab.removeText")}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
