import { useEffect, useMemo, useState } from "react";

import { ipc } from "../../services/ipc";
import type { DiffTarget } from "../../stores/diff";
import { useRepoState } from "../../stores/repoState";
import type { FileDiff } from "../../types/generated/FileDiff";
import { type Annotations, canAnnotate, hasRemoved } from "./annotations";
import { versions } from "./versions";

export interface AnnotationsState {
  /** The lines of this diff can have authors. */
  possible: boolean;
  /** Git could not tell them, e.g. for a very large file. */
  failed: boolean;
  /** `null` until loaded. */
  annotations: Annotations | null;
}

/** Loads the blame of both sides of `diff` while `enabled`. */
export function useAnnotations(
  path: string,
  target: DiffTarget,
  diff: FileDiff | null,
  enabled: boolean,
): AnnotationsState {
  // A commit moves HEAD and gives uncommitted lines their author.
  const refs = useRepoState(
    (state) => state.repos[path]?.snapshot?.refsFingerprint,
  );
  const [loaded, setLoaded] = useState<{
    target: DiffTarget;
    annotations: Annotations | null;
  } | null>(null);
  const possible =
    diff !== null &&
    diff.path === target.file &&
    canAnnotate(diff, target.source);

  useEffect(() => {
    if (!enabled || !possible) return;
    let live = true;
    const [before, after, beforeFile] = versions(target);
    const oldFile = diff.oldPath ?? beforeFile;
    const uncommitted = target.source.kind === "unstaged";
    // Without one side the lines of the other still have their authors.
    const side = (wanted: boolean, load: () => ReturnType<typeof ipc.fileAnnotate>) =>
      wanted ? load().catch(() => null) : Promise.resolve(null);
    void Promise.all([
      side(!diff.newFile && hasRemoved(diff), () =>
        ipc.fileAnnotate(path, oldFile, before, null, []),
      ),
      side(!diff.deletedFile, () =>
        ipc.fileAnnotate(
          path,
          target.file,
          after,
          uncommitted ? diff.oldPath : null,
          target.mergeParents ?? [],
        ),
      ),
    ]).then(([old, now]) => {
      if (!live) return;
      const known = diff.deletedFile ? old : now;
      setLoaded({
        target,
        annotations: known ? { before: old, after: now } : null,
      });
    });
    return () => {
      live = false;
    };
  }, [enabled, possible, path, target, diff, refs]);

  return useMemo(() => {
    const current = loaded?.target === target ? loaded : null;
    return {
      possible,
      failed: current !== null && current.annotations === null,
      annotations: current?.annotations ?? null,
    };
  }, [loaded, target, possible]);
}
