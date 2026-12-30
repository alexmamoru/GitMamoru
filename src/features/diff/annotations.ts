/** Who last changed each line of a diff, and when (DIFF-13). */
import type { Blame } from "../../types/generated/Blame";
import type { BlameCommit } from "../../types/generated/BlameCommit";
import type { DiffLine } from "../../types/generated/DiffLine";
import type { DiffSource } from "../../types/generated/DiffSource";
import type { FileDiff } from "../../types/generated/FileDiff";
import { hash } from "../commit-graph/avatar";

/** Blame of the two sides; `null` for a side without one. */
export interface Annotations {
  before: Blame | null;
  after: Blame | null;
}

const UNCOMMITTED = /^0+$/;

/** Whether the lines of this diff can have authors at all. */
export function canAnnotate(diff: FileDiff, source: DiffSource): boolean {
  if (diff.binary || diff.tooLarge || diff.hunks.length === 0) return false;
  const uncommitted =
    source.kind === "unstaged" ||
    source.kind === "staged" ||
    (source.kind === "versions" && source.to === null);
  // Nobody has committed a line of a new file yet.
  return !(uncommitted && diff.newFile);
}

export const hasRemoved = (diff: FileDiff): boolean =>
  diff.hunks.some((hunk) => hunk.lines.some((l) => l.kind === "removed"));

/**
 * The commit a line comes from: a removed line's in the older version, any
 * other line's in the newer one. `null` when it is not committed yet,
 * `undefined` when it is not known.
 */
export function commitOf(
  annotations: Annotations,
  line: DiffLine,
): BlameCommit | null | undefined {
  const [blame, number] =
    line.kind === "removed"
      ? [annotations.before, line.old]
      : [annotations.after, line.new];
  if (!blame || number === null) return undefined;
  const found = blame.lines[number - 1];
  const commit = found && blame.commits[found.commit];
  if (!commit) return undefined;
  return UNCOMMITTED.test(commit.oid) ? null : commit;
}

/** The last word of a name, as there is little room: "Ann Lee" → "Lee". */
export function shortAuthor(name: string): string {
  return name.trim().split(/\s+/).pop() ?? "";
}

/** A pale background that is the same for every commit of an author. */
export function authorTint(commit: BlameCommit): string {
  const hue = hash(commit.email.toLowerCase() || commit.author) % 360;
  return `hsl(${String(hue)} 65% 50% / 0.18)`;
}
