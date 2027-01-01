import { createDialogs } from "./dialogs";

/** A tag dialog of a repository. */
export type TagDialog =
  | { kind: "create"; target: string; targetLabel: string }
  | { kind: "delete"; name: string }
  | { kind: "deleteRemote"; name: string; remote: string }
  | { kind: "details"; name: string };

export const useTagDialogs = createDialogs<TagDialog>();
