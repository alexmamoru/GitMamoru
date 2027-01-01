/**
 * Settings > Integrations > one provider (SET-9, GL-ACC-1..8, GL-SEC-9,
 * PRV-1): the accounts of a cloud service or of self-hosted servers, each
 * with its state. A token is typed once, checked against the server and
 * kept in the Secret Service.
 */
import { openLink } from "../../app/openLink";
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
import { errorText } from "../../i18n/errorText";
import { toAppError } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { notifySuccess } from "../../stores/notifications";
import type { Account } from "../../types/generated/Account";
import type { AppError } from "../../types/generated/AppError";
import { HostingAvatar } from "../hosting/HostingAvatar";
import {
  type Integration,
  type IntegrationId,
  PROVIDER_NAMES,
  TOKEN_SCOPES,
  integration as integrationById,
  integrationOf,
  tokenPageUrl,
} from "../hosting/providers";

/** A scope name as an i18n key (`read:org` → `read_org`). */
const scopeKey = (scope: string) => scope.replace(/[:.]/g, "_");

/** Adding an account, or a new token for one (GL-ACC-1, 3, 4, 6). */
function AccountForm({
  account,
  entry,
  onDone,
}: {
  account: Account | null;
  entry: Integration;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const keyring = useHosting((state) => state.keyring);
  const add = useHosting((state) => state.add);
  const selfManaged = entry.instance === null;
  const provider = PROVIDER_NAMES[entry.provider];
  const [instance, setInstance] = useState(
    account?.instanceUrl ?? entry.instance ?? "",
  );
  const [login, setLogin] = useState(account?.login ?? "");
  const [token, setToken] = useState("");
  // A new token keeps the account's choice of storage.
  const [sessionOnly, setSessionOnly] = useState(
    keyring === false || account?.storage === "session",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const submit = () => {
    if (!token.trim() || busy) return;
    if (entry.needsLogin && !login.trim()) return;
    setBusy(true);
    setError(null);
    add({
      provider: entry.provider,
      instanceUrl: instance,
      login: entry.needsLogin ? login.trim() : null,
      token,
      sessionOnly,
    })
      .then(
        (saved) => {
          setToken("");
          notifySuccess(
            t("accounts.connected", {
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
          ? t("accounts.newTokenFor", { user: account.username })
          : t("accounts.addAccount")}
      </h3>
      {/* As in the reference: labels on the left, fields on the right. */}
      <div className="grid grid-cols-[10rem_1fr] items-start gap-x-4 gap-y-3">
        <label htmlFor="account-host" className="pt-1.5 text-right text-muted">
          {t("accounts.instance")}
        </label>
        <div className="flex flex-col gap-1">
          <input
            id="account-host"
            className="h-8 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent disabled:opacity-60"
            value={instance}
            disabled={account !== null || !selfManaged}
            spellCheck={false}
            autoFocus={selfManaged && account === null}
            placeholder={
              entry.provider === "github"
                ? "https://github.example.com"
                : "https://gitlab.example.com"
            }
            onChange={(event) => {
              setInstance(event.target.value);
            }}
          />
          <span className="text-xs text-muted">
            {t(`accounts.instanceHint.${entry.id}`)}
          </span>
        </div>
        {entry.needsLogin ? (
          <>
            <label
              htmlFor="account-login"
              className="pt-1.5 text-right text-muted"
            >
              {t("accounts.login")}
            </label>
            <div className="flex flex-col gap-1">
              <input
                id="account-login"
                type="email"
                className="h-8 rounded border border-subtle bg-raised px-2 text-fg outline-none focus:border-accent"
                value={login}
                spellCheck={false}
                autoFocus={account === null}
                onChange={(event) => {
                  setLogin(event.target.value);
                }}
              />
              <span className="text-xs text-muted">
                {t("accounts.loginHint")}
              </span>
            </div>
          </>
        ) : null}
        <label htmlFor="account-token" className="pt-1.5 text-right text-muted">
          {t("accounts.token", { context: entry.provider })}
        </label>
        <div className="flex flex-col gap-2">
          <input
            id="account-token"
            type="password"
            autoComplete="off"
            className="h-8 rounded border border-subtle bg-raised px-2 font-mono text-xs text-fg outline-none focus:border-accent"
            value={token}
            placeholder={entry.tokenPlaceholder}
            spellCheck={false}
            onChange={(event) => {
              setToken(event.target.value);
            }}
          />
          <p className="text-xs text-muted">
            {t("accounts.needsToken")}{" "}
            <span className="text-accent">
              {entry.provider === "bitbucket"
                ? "id.atlassian.com"
                : host || t("accounts.yourServer")}
            </span>{" "}
            {t("accounts.withSettings")}
          </p>
          <div className="rounded bg-raised px-3 py-2 text-xs">
            <p className="font-medium">{t("accounts.expiresAt")}</p>
            <p className="mb-1.5 pl-3 italic text-muted">
              {t("accounts.expiresHint", { context: entry.provider })}
            </p>
            <p className="font-medium">{t("accounts.scopesTitle")}</p>
            {TOKEN_SCOPES[entry.provider].map((scope) => (
              <p key={scope} className="flex items-center gap-1.5 pl-3">
                <CheckSquare size={12} className="text-muted" />
                <span className="font-mono font-medium">{scope}</span>
                <span className="text-muted">
                  — {t(`accounts.scope.${scopeKey(scope)}`)}
                </span>
              </p>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button
              className="h-8 border border-accent/60"
              disabled={!host}
              onClick={() =>
                openLink(tokenPageUrl(entry.provider, instance))
              }
            >
              <ExternalLink size={13} />
              {t("accounts.generateToken", { provider })}
            </Button>
            {entry.provider === "gitlab" ? (
              <span className="text-xs text-muted">
                {t("accounts.olderServer")}{" "}
                <button
                  type="button"
                  disabled={!host}
                  className="text-accent hover:underline disabled:opacity-50"
                  onClick={() =>
                    openLink(tokenPageUrl("gitlab", instance, true))
                  }
                >
                  {t("accounts.generateHere")}
                </button>
              </span>
            ) : null}
          </div>
          <span className="text-xs text-muted">{t("accounts.tokenHint", { context: entry.provider })}</span>
        </div>
      </div>
      {keyring === false ? (
        <p className="rounded border border-caution/60 bg-caution/10 p-2 text-xs text-caution">
          {t("accounts.noKeyring")}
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
        {t("accounts.sessionOnly")}
      </label>
      {error ? (
        <p role="alert" className="select-text pl-[11rem] text-xs text-danger">
          {errorText(error)}
        </p>
      ) : null}
      <div className="flex gap-2 pl-[11rem]">
        <Button
          type="submit"
          variant="primary"
          disabled={
            busy || !token.trim() || !host || (entry.needsLogin && !login.trim())
          }
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : null}
          {t("accounts.connect")}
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
  const status = useHosting((state) => state.status[account.id]);
  const check = useHosting((state) => state.check);
  const state = status?.state;
  return (
    <li className="flex flex-col gap-2 rounded border border-subtle bg-surface p-3">
      <div className="flex items-center gap-3">
        <HostingAvatar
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
              <span className="text-success">{t("accounts.state.connected")}</span>
            </>
          ) : (
            <>
              <XCircle size={16} className="text-danger" />
              <span className="text-danger">{t(`accounts.state.${state}`)}</span>
            </>
          )}
        </span>
        <Button className="h-7 border border-subtle" onClick={onNewToken}>
          {t("accounts.newToken")}
        </Button>
        <Button
          className="h-7 border border-danger/60 text-danger"
          onClick={onRemove}
        >
          {t("accounts.remove")}
        </Button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 pl-[52px] text-xs text-muted">
        <span>
          {account.storage === "keyring"
            ? t("accounts.storedInKeyring")
            : t("accounts.storedInSession")}
        </span>
        {status?.state === "connected" && status.token ? (
          <>
            {status.token.name ? (
              <span>
                {t("accounts.tokenName", { name: status.token.name })}
              </span>
            ) : null}
            <span>
              {status.token.expiresAt
                ? t("accounts.expires", { date: status.token.expiresAt })
                : t("accounts.noExpiry")}
            </span>
            {status.token.scopes.length > 0 ? (
              <span>
                {t("accounts.scopes", {
                  scopes: status.token.scopes.join(", "),
                })}
              </span>
            ) : null}
          </>
        ) : null}
        {status?.state === "connected" && status.missing.length > 0 ? (
          <span className="text-caution">
            {t("accounts.missing", { scopes: status.missing.join(", ") })}
          </span>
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
            {t("accounts.checkAgain")}
          </button>
        ) : null}
      </div>
    </li>
  );
}

export function AccountSettings({
  integrationId,
}: {
  integrationId: IntegrationId;
}) {
  const { t } = useTranslation();
  const entry = integrationById(integrationId);
  const all = useHosting((state) => state.accounts);
  const accounts = all.filter((a) => integrationOf(a) === integrationId);
  const load = useHosting((state) => state.load);
  const remove = useHosting((state) => state.remove);
  const [form, setForm] = useState<{ account: Account | null } | null>(null);
  const [removing, setRemoving] = useState<Account | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4 py-3">
      <h2 className="text-lg font-semibold">
        {t(`integrations.${integrationId}`)}
      </h2>
      <p className="text-muted">{t(`accounts.intro.${integrationId}`)}</p>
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
          entry={entry}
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
          {t("accounts.addAccount")}
        </Button>
      )}
      <p className="text-xs text-muted">{t("accounts.privacy")}</p>
      {removing ? (
        <ConfirmDialog
          title={t("accounts.removeTitle", {
            user: removing.username,
            instance: removing.instanceUrl,
          })}
          confirmLabel={t("accounts.remove")}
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
          <p>
            {t("accounts.removeText", {
              provider: PROVIDER_NAMES[removing.provider],
            })}
          </p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
