/**
 * Settings > Integrations > GitLab (SET-9, GL-ACC-1..8, GL-SEC-9): accounts on
 * GitLab.com and self-hosted instances, each with its state. A token is typed
 * once, checked against the instance and kept in the Secret Service.
 */
import {
  CheckCircle2,
  CheckSquare,
  ExternalLink,
  Loader2,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { ipc, toAppError } from "../../services/ipc";
import { tokenPageUrl, useGitlab } from "../../stores/gitlab";
import { notifySuccess } from "../../stores/notifications";
import type { Account } from "../../types/generated/Account";
import type { AppError } from "../../types/generated/AppError";
import { GitlabAvatar } from "../gitlab/GitlabAvatar";

const DEFAULT_INSTANCE = "https://gitlab.com";

function errorText(t: (key: string) => string, error: AppError) {
  return `${t(`errors.${error.code}`)}${error.detail ? ` ${error.detail}` : ""}`;
}

/** Adding an account, or a new token for one (GL-ACC-1, 3, 4, 6). */
function AccountForm({
  account,
  selfManaged,
  onDone,
}: {
  account: Account | null;
  /** A self-hosted instance (address typed) rather than GitLab.com. */
  selfManaged: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const keyring = useGitlab((state) => state.keyring);
  const add = useGitlab((state) => state.add);
  const [instance, setInstance] = useState(
    account?.instanceUrl ?? (selfManaged ? "" : DEFAULT_INSTANCE),
  );
  const [token, setToken] = useState("");
  // A new token keeps the account's choice of storage.
  const [sessionOnly, setSessionOnly] = useState(
    keyring === false || account?.storage === "session",
  );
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

  const host = instance.trim().replace(/\/+$/, "");
  return (
    <form
      className="flex flex-col gap-4 rounded border border-subtle bg-surface p-4"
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
      {/* As in the reference: labels on the left, fields on the right. */}
      <div className="grid grid-cols-[10rem_1fr] items-start gap-x-4 gap-y-3">
        <label htmlFor="gitlab-host" className="pt-1.5 text-right text-muted">
          {t("gitlab.instance")}
        </label>
        <div className="flex flex-col gap-1">
          <input
            id="gitlab-host"
            className="h-8 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent disabled:opacity-60"
            value={instance}
            disabled={account !== null || !selfManaged}
            spellCheck={false}
            autoFocus={selfManaged && account === null}
            placeholder="https://gitlab.example.com"
            onChange={(event) => {
              setInstance(event.target.value);
            }}
          />
          <span className="text-xs text-muted">
            {t(selfManaged ? "gitlab.instanceHintSelf" : "gitlab.instanceHint")}
          </span>
        </div>
        <label htmlFor="gitlab-token" className="pt-1.5 text-right text-muted">
          {t("gitlab.token")}
        </label>
        <div className="flex flex-col gap-2">
          <input
            id="gitlab-token"
            type="password"
            autoComplete="off"
            className="h-8 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent"
            value={token}
            placeholder="glpat-…"
            spellCheck={false}
            onChange={(event) => {
              setToken(event.target.value);
            }}
          />
          <p className="text-xs text-muted">
            {t("gitlab.needsToken")}{" "}
            <span className="text-accent">
              {host || t("gitlab.yourServer")}
            </span>{" "}
            {t("gitlab.withSettings")}
          </p>
          <div className="rounded bg-raised px-3 py-2 text-xs">
            <p className="font-medium">{t("gitlab.expiresAt")}</p>
            <p className="mb-1.5 pl-3 italic text-muted">
              {t("gitlab.expiresHint")}
            </p>
            <p className="font-medium">{t("gitlab.scopesTitle")}</p>
            {(["api", "read_user"] as const).map((scope) => (
              <p key={scope} className="flex items-center gap-1.5 pl-3">
                <CheckSquare size={12} className="text-muted" />
                <span className="font-mono font-medium">{scope}</span>
                <span className="text-muted">
                  — {t(`gitlab.scope.${scope}`)}
                </span>
              </p>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button
              className="h-8 border border-accent/60"
              disabled={!host}
              onClick={() => void ipc.openUrl(tokenPageUrl(instance))}
            >
              <ExternalLink size={13} />
              {t("gitlab.generateToken")}
            </Button>
            <span className="text-xs text-muted">
              {t("gitlab.olderServer")}{" "}
              <button
                type="button"
                disabled={!host}
                className="text-accent hover:underline disabled:opacity-50"
                onClick={() =>
                  void ipc.openUrl(tokenPageUrl(instance, "legacy"))
                }
              >
                {t("gitlab.generateHere")}
              </button>
            </span>
          </div>
          <span className="text-xs text-muted">{t("gitlab.tokenHint")}</span>
        </div>
      </div>
      {keyring === false ? (
        <p className="rounded border border-caution/60 bg-caution/10 p-2 text-xs text-caution">
          {t("gitlab.noKeyring")}
        </p>
      ) : null}
      <label className="flex items-center gap-2 pl-[11rem] text-xs">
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
        <p role="alert" className="select-text pl-[11rem] text-xs text-danger">
          {errorText(t, error)}
        </p>
      ) : null}
      <div className="flex gap-2 pl-[11rem]">
        <Button
          type="submit"
          variant="primary"
          disabled={busy || !token.trim() || !host}
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : null}
          {t("gitlab.connect")}
        </Button>
        <Button className="border border-subtle" onClick={onDone}>
          {t("common.cancel")}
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
        <GitlabAvatar
          account={account.id}
          url={
            status?.state === "connected"
              ? status.user.avatarUrl
              : account.avatarUrl
          }
          seed={`${account.instanceUrl}/${account.username}`}
          size={40}
        />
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

/** Accounts on GitLab.com are one integration, self-hosted ones another. */
export function isGitlabCom(account: Account): boolean {
  return account.instanceUrl.replace(/\/+$/, "").toLowerCase() === DEFAULT_INSTANCE;
}

export function GitlabSettings({ selfManaged }: { selfManaged: boolean }) {
  const { t } = useTranslation();
  const all = useGitlab((state) => state.accounts);
  const accounts = all.filter((a) => isGitlabCom(a) !== selfManaged);
  const load = useGitlab((state) => state.load);
  const remove = useGitlab((state) => state.remove);
  const [form, setForm] = useState<{ account: Account | null } | null>(null);
  const [removing, setRemoving] = useState<Account | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4 py-3">
      <h2 className="text-lg font-semibold">
        {t(selfManaged ? "integrations.gitlabSelf" : "integrations.gitlab")}
      </h2>
      <p className="text-muted">
        {t(selfManaged ? "gitlab.introSelf" : "gitlab.introCom")}
      </p>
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
          selfManaged={selfManaged}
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
