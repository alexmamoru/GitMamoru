import { createDialogs } from "./dialogs";

/** A branch dialog waiting for the user, per repository. */
export type BranchDialog =
  /** `start`: commit id or full ref name; `null` for HEAD. */
  | { kind: "create"; start: string | null; startLabel: string | null }
  | { kind: "rename"; name: string }
  | { kind: "delete"; name: string; force: boolean }
  | { kind: "upstream"; branch: string; current: string | null }
  | { kind: "detach"; oid: string };

export const useBranchDialogs = createDialogs<BranchDialog>();
