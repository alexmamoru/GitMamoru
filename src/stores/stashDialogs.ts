import { createDialogs } from "./dialogs";

import type { StashEntry } from "../types/generated/StashEntry";

/** A stash dialog: create one (all changes or some files), or confirm a drop. */
export type StashDialog =
  { kind: "create"; paths: string[] } | { kind: "drop"; entry: StashEntry };

/** Open stash dialog per repository. */
export const useStashDialogs = createDialogs<StashDialog>();
