/**
 * The words for an error: its code translated, naming the provider an API
 * error came from (PRV-3), and, unless left out, the technical detail.
 */
import { PROVIDER_NAMES } from "../features/hosting/providers";
import type { AppError } from "../types/generated/AppError";
import i18n from "./index";

/** Why it failed, in the interface's language. */
export function errorReason(error: AppError): string {
  return i18n.t(`errors.${error.code}`, {
    provider: error.provider
      ? PROVIDER_NAMES[error.provider]
      : i18n.t("hosting.anyProvider"),
  });
}

/** The reason and the detail, for a line in a dialog or panel. */
export function errorText(error: AppError): string {
  const reason = errorReason(error);
  return error.detail ? `${reason} ${error.detail}` : reason;
}
