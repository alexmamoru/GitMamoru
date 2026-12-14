/**
 * The only module that talks to the Rust backend (ARCH-P4). Every command is
 * wrapped here with its argument and result types, and every failure is
 * normalised to an `AppError`.
 */
import { invoke } from "@tauri-apps/api/core";

import type { AppError } from "../types/generated/AppError";
import type { AppInfo } from "../types/generated/AppInfo";
import type { ErrorCode } from "../types/generated/ErrorCode";
import type { UserLocales } from "../types/generated/UserLocales";

const ERROR_CODES: Record<ErrorCode, true> = {
  internal: true,
  invalid_input: true,
  io: true,
  database: true,
};

function isAppError(value: unknown): value is AppError {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" &&
    candidate.code in ERROR_CODES &&
    typeof candidate.message === "string"
  );
}

/** Converts anything thrown by `invoke` into an `AppError`. */
export function toAppError(thrown: unknown): AppError {
  if (isAppError(thrown)) return { ...thrown, detail: thrown.detail ?? null };
  const detail = thrown instanceof Error ? thrown.message : typeof thrown === "string" ? thrown : null;
  return { code: "internal", message: "Unexpected error while calling the backend.", detail };
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (thrown) {
    // Rejections are plain `AppError` data, the same shape the backend sends.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw toAppError(thrown);
  }
}

export const ipc = {
  appInfo: () => call<AppInfo>("app_info"),
  /** All stored settings as `key -> JSON text`. */
  settingsLoad: () => call<Record<string, string>>("settings_load"),
  /** Stores `value`, which must be JSON text, under `key`. */
  settingsSet: async (key: string, value: string): Promise<void> => {
    await call<null>("settings_set", { key, value });
  },
  localesLoadUser: () => call<UserLocales>("locales_load_user"),
};
