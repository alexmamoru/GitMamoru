import { createDialogs } from "./dialogs";

import type { ResetMode } from "../types/generated/ResetMode";

/** Confirmations of history operations. */
export type OperationDialog =
  | { kind: "reword"; oid: string; label: string }
  | {
      kind: "reset";
      oid: string;
      label: string;
      mode: ResetMode;
      branch: string | null;
    }
  | { kind: "abort"; operation: string }
  | { kind: "interactive"; base: string; label: string; branch: string };

export const useOperationDialogs = createDialogs<OperationDialog>();
