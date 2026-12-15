import { GitBranch, Pencil, Plus, TreeDeciduous } from "lucide-react";
import { useTranslation } from "react-i18next";
import { openRepository } from "../../app/repositoryActions";
import { Button } from "../../components/ui/Button";
import { useRepoState } from "../../stores/repoState";

/**
 * Right panel for another worktree's uncommitted-changes row: what is there
 * and a way to open that worktree (its changes are worked on there).
 */
export function WorktreeRowPanel({
  path,
  folder,
}: {
  path: string;
  folder: string;
}) {
  const { t } = useTranslation();
  const worktree = useRepoState((state) =>
    state.repos[path]?.worktrees?.find((w) => w.path === folder),
  );
  const added = worktree?.added ?? 0;
  const modified = Math.max(0, (worktree?.changes ?? 0) - added);
  return (
    <div className="flex h-full flex-col gap-3 p-3 text-sm">
      <p className="text-xs text-muted">{t("graph.worktreeRow")}</p>
      <div className="flex min-w-0 items-center gap-2">
        <TreeDeciduous size={14} className="shrink-0 text-accent" />
        <GitBranch size={12} className="shrink-0 text-muted" />
        <span className="truncate font-medium">
          {worktree?.branch ??
            folder.split("/").filter(Boolean).pop() ??
            folder}
        </span>
      </div>
      <p className="select-text break-all text-xs text-muted">
        {t("graph.worktreeFolder", { path: folder })}
      </p>
      <div className="flex items-center gap-3 text-xs">
        {modified > 0 ? (
          <span className="inline-flex items-center gap-1 text-warning">
            <Pencil size={12} aria-hidden />
            {modified}
          </span>
        ) : null}
        {added > 0 ? (
          <span className="inline-flex items-center gap-1 text-success">
            <Plus size={12} aria-hidden />
            {added}
          </span>
        ) : null}
      </div>
      <div>
        <Button
          variant="primary"
          onClick={() => {
            void openRepository(folder);
          }}
        >
          {t("graph.openWorktree")}
        </Button>
      </div>
    </div>
  );
}
