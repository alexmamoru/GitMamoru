/** Which two versions the file history compares (HIST-2, HIST-4). */
import type { DiffTarget } from "../../stores/diff";
import type { FileCommit } from "../../types/generated/FileCommit";

/**
 * The change of the file in `newer` (against its first parent), or between
 * `older` and `newer` when two commits are chosen. Names are taken from each
 * commit, so the diff stays right across renames.
 */
export function versionsTarget(
  commits: FileCommit[],
  newer: FileCommit,
  older: FileCommit | null,
): DiffTarget {
  if (older) {
    // Whichever was clicked first, compare the older one with the newer one.
    const [from, to] =
      commits.indexOf(older) > commits.indexOf(newer)
        ? [older, newer]
        : [newer, older];
    return {
      file: to.path,
      source: {
        kind: "versions",
        from: from.oid,
        to: to.oid,
        fromPath: from.path,
      },
      siblings: [],
    };
  }
  return {
    file: newer.path,
    source: {
      kind: "versions",
      from: newer.parents[0] ?? null,
      to: newer.oid,
      fromPath: newer.oldPath ?? newer.path,
    },
    siblings: [],
  };
}
