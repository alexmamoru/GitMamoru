/**
 * Translations that follow the provider of a repository's project (PRV-3):
 * `{{provider}}` is its name, and a key with a provider variant
 * (`title_github`) is used for that provider, the plain key otherwise.
 */
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import i18n from "../../i18n";
import { useHosting, useLinkedProvider } from "../../stores/hosting";
import type { ProviderKind } from "../../types/generated/ProviderKind";
import { PROVIDER_NAMES } from "./providers";

export type HostingT = (key: string, options?: Record<string, unknown>) => string;

/** The options that name a provider in a translation. */
export function providerOptions(provider: ProviderKind | null | undefined) {
  return {
    provider: provider ? PROVIDER_NAMES[provider] : i18n.t("hosting.anyProvider"),
    context: provider ?? undefined,
  };
}

/** `t` for the views of a repository's project. */
export function useHostingT(path: string): HostingT {
  const { t } = useTranslation();
  const provider = useLinkedProvider(path);
  return useCallback(
    (key, options) => t(key, { ...providerOptions(provider), ...options }),
    [t, provider],
  );
}

/** The same outside components, e.g. in actions. */
export function hostingT(path: string): HostingT {
  const provider = useHosting.getState().repos[path]?.link?.provider;
  return (key, options) => i18n.t(key, { ...providerOptions(provider), ...options });
}
