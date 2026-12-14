import { useTranslation } from "react-i18next";

import { PhaseBadge } from "../../components/ui/PhaseBadge";
import type { Changes } from "../../types/generated/Changes";
import type { StatusEntry } from "../../types/generated/StatusEntry";
import { CHANGE_LETTER } from "../../utils/git";
import { splitPath } from "../../utils/paths";

type Group = "conflicted" | "staged" | "unstaged" | "untracked";

const LETTER_CLASS: Record<string, string> = {
  A: "text-success",
  "?": "text-success",
  D: "text-danger",
  U: "text-danger",
};

function letterFor(group: Group, entry: StatusEntry): string {
  switch (group) {
    case "conflicted":
      return "U";
    case "untracked":
      return "?";
    case "staged":
      return entry.index ? CHANGE_LETTER[entry.index] : "";
    case "unstaged":
      return entry.worktree ? CHANGE_LETTER[entry.worktree] : "";
  }
}

function inGroup(group: Group, entry: StatusEntry): boolean {
  switch (group) {
    case "conflicted":
      return entry.conflict !== null;
    case "untracked":
      return entry.untracked;
    case "staged":
      return entry.index !== null;
    case "unstaged":
      return entry.worktree !== null;
  }
}

function EntryRow({ group, entry }: { group: Group; entry: StatusEntry }) {
  const [directory, file] = splitPath(entry.path);
  const letter = letterFor(group, entry);
  const title = entry.origPath ? `${entry.origPath} → ${entry.path}` : entry.path;
  return (
    <li className="flex h-6 items-center gap-2 px-3 text-xs" title={title}>
      <span className={`w-3 shrink-0 text-center font-mono font-semibold ${LETTER_CLASS[letter] ?? "text-accent"}`}>
        {letter}
      </span>
      <span className="min-w-0 truncate">
        <span className="text-fg">{file}</span>
        {directory ? <span className="ml-1.5 text-muted">{directory}</span> : null}
      </span>
    </li>
  );
}

const GROUPS: Group[] = ["conflicted", "staged", "unstaged", "untracked"];

/** Right panel: the working tree status, read-only until staging arrives in Phase 4. */
export function WorkingTreePanel({ changes }: { changes: Changes | null }) {
  const { t } = useTranslation();
  if (!changes) {
    return <p className="p-4 text-muted">{t("workingTree.bare")}</p>;
  }
  const truncated = changes.entries.length < changes.total;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle px-3">
        <h2 className="flex-1 text-xs font-semibold uppercase tracking-wide text-muted">{t("workingTree.title")}</h2>
        <span className="text-xs text-muted">{t("workingTree.staging")}</span>
        <PhaseBadge phase={4} />
      </div>
      {changes.total === 0 ? (
        <p className="p-4 text-center text-muted">{t("workingTree.clean")}</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {GROUPS.map((group) => {
            const entries = changes.entries.filter((entry) => inGroup(group, entry));
            const count = changes[group];
            if (count === 0) return null;
            return (
              <section key={group} aria-label={t(`workingTree.groups.${group}`)}>
                <h3 className="flex h-7 items-center justify-between px-3 text-xs font-semibold text-muted">
                  <span>{t(`workingTree.groups.${group}`)}</span>
                  <span>{count}</span>
                </h3>
                <ul>
                  {entries.map((entry) => (
                    <EntryRow key={`${group}:${entry.path}`} group={group} entry={entry} />
                  ))}
                </ul>
              </section>
            );
          })}
          {truncated ? (
            <p className="px-3 pt-2 text-xs text-muted">
              {t("workingTree.truncated", { shown: changes.entries.length, total: changes.total })}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
