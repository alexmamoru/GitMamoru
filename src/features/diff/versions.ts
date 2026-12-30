import type { DiffTarget } from "../../stores/diff";
import type { FileVersion } from "../../types/generated/FileVersion";

/** The two versions a diff compares, and the file's name in the older one. */
export function versions(target: DiffTarget): [FileVersion, FileVersion, string] {
  switch (target.source.kind) {
    case "unstaged":
      return [{ kind: "index" }, { kind: "worktree" }, target.file];
    case "staged":
      return [{ kind: "head" }, { kind: "index" }, target.file];
    case "commit":
      return [
        { kind: "parent", oid: target.source.oid },
        { kind: "commit", oid: target.source.oid },
        target.file,
      ];
    case "versions":
      return [
        target.source.from
          ? { kind: "commit", oid: target.source.from }
          : { kind: "parent", oid: target.source.to ?? "" },
        target.source.to
          ? { kind: "commit", oid: target.source.to }
          : { kind: "worktree" },
        target.source.fromPath ?? target.file,
      ];
  }
}
