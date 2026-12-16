/**
 * Settings > Integrations: the providers, then the accounts of the chosen
 * one (SET-9, PRV-1). A provider is listed once it fully works (RULE-6).
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ProviderIcon } from "../hosting/ProviderIcon";
import {
  INTEGRATIONS,
  type IntegrationId,
  integrationOf,
} from "../hosting/providers";
import { useHosting } from "../../stores/hosting";
import { AccountSettings } from "./AccountSettings";

export function IntegrationsSettings() {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<IntegrationId>("gitlab");
  const accounts = useHosting((state) => state.accounts);
  const count = (id: IntegrationId) =>
    accounts.filter((account) => integrationOf(account) === id).length;
  return (
    <div className="flex h-full">
      <nav
        aria-label={t("integrations.list")}
        className="w-64 shrink-0 overflow-y-auto border-r border-subtle bg-surface py-2"
      >
        {INTEGRATIONS.filter((entry) => entry.available).map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-current={chosen === entry.id}
            className={`flex h-9 w-full items-center gap-2.5 px-3 text-left ${chosen === entry.id ? "bg-selection text-fg" : "text-fg hover:bg-raised"}`}
            onClick={() => {
              setChosen(entry.id);
            }}
          >
            <ProviderIcon provider={entry.provider} />
            <span className="flex-1 truncate">
              {t(`integrations.${entry.id}`)}
            </span>
            {count(entry.id) > 0 ? (
              <span className="text-xs text-success">{count(entry.id)}</span>
            ) : null}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="max-w-4xl p-6">
          <AccountSettings key={chosen} integrationId={chosen} />
        </div>
      </div>
    </div>
  );
}
