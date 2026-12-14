import { Minus, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { staging } from "../../app/stagingActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { IconButton } from "../../components/ui/IconButton";
import { PhaseBadge } from "../../components/ui/PhaseBadge";
import type { Changes } from "../../types/generated/Changes";
import type { StatusEntry } from "../../types/generated/StatusEntry";
import { CHANGE_LETTER } from "../../utils/git";
import { splitPath } from "../../utils/paths";
import { CommitForm } from "../staging/CommitForm";
import { FileList, FileViewToggle } from "../../components/files/FileList";
import { useRepoState } from "../../stores/repoState";
import { useSettings } from "../../stores/settings";
import { treeOrder } from "../../utils/fileTree";
import { onRowListKeyDown } from "../../utils/listKeys";
import { sameSource, useDiff } from "../../stores/diff";
import type { DiffSource } from "../../types/generated/DiffSource";

type Group = "conflicted" | "unstaged" | "untracked" | "staged";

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

/** A pending discard waiting for confirmation. */
interface Discard {
  files: StatusEntry[];
}

interface RowProps {
  group: Group;
  entry: StatusEntry;
  actions: ReactNode;
  open: (() => void) | null;
  current: boolean;
  indent: number;
  /** Show only the file name; the folder is shown by the tree. */
  nameOnly: boolean;
}

function EntryRow({
  group,
  entry,
  actions,
  open,
  current,
  indent,
  nameOnly,
}: RowProps) {
  const [directory, file] = splitPath(entry.path);
  const letter = letterFor(group, entry);
  const title = entry.origPath
    ? `${entry.origPath} → ${entry.path}`
    : entry.path;
  return (
    <li
      className={`group flex h-6 cursor-default items-center gap-2 pr-3 text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent ${current ? "bg-selection" : "hover:bg-raised"}`}
      style={{ paddingLeft: indent }}
      title={title}
      data-row="file"
      tabIndex={-1}
      onClick={open ?? undefined}
    >
      <span
        className={`w-3 shrink-0 text-center font-mono font-semibold ${LETTER_CLASS[letter] ?? "text-accent"}`}
      >
        {letter}
      </span>
      <span className="min-w-0 flex-1 truncate">
        <span className="text-fg">{file}</span>
        {directory && !nameOnly ? (
          <span className="ml-1.5 text-muted">{directory}</span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
        {actions}
      </span>
    </li>
  );
}

interface WorkingTreePanelProps {
  path: string;
  changes: Changes | null;
  canAmend: boolean;
}

/** Right panel for uncommitted changes: staging, discarding and the commit form (STAGE-1..5). */
export function WorkingTreePanel({
  path,
  changes,
  canAmend,
}: WorkingTreePanelProps) {
  const { t } = useTranslation();
  const [discarding, setDiscarding] = useState<Discard | null>(null);
  const target = useDiff((state) => state.targets[path]);
  const openDiff = useDiff((state) => state.open);
  const [busy, setBusy] = useState(false);
  const view = useSettings((state) => state.fileListView);
  const head = useRepoState((state) => state.repos[path]?.snapshot?.head);

  if (!changes) {
    return <p className="p-4 text-muted">{t("workingTree.bare")}</p>;
  }
  const truncated = changes.entries.length < changes.total;
  const of = (group: Group) =>
    changes.entries.filter((entry) => inGroup(group, entry));
  const ordered = (files: StatusEntry[]) =>
    view === "tree" ? treeOrder(files) : files;
  const unstagedFiles = [...of("unstaged"), ...of("untracked")];

  const confirmDiscard = () => {
    if (!discarding) return;
    setBusy(true);
    void staging
      .discard(
        path,
        discarding.files.map((f) => f.path),
      )
      .finally(() => {
        setBusy(false);
        setDiscarding(null);
      });
  };

  const actionsFor = (group: Group, entry: StatusEntry): ReactNode => {
    if (group === "conflicted") return <PhaseBadge phase={5} />;
    if (group === "staged") {
      return (
        <IconButton
          label={t("staging.unstage")}
          className="size-5"
          onClick={(event) => {
            event.stopPropagation();
            void staging.unstage(path, [entry.path]);
          }}
        >
          <Minus size={13} />
        </IconButton>
      );
    }
    return (
      <>
        <IconButton
          label={t("staging.discard")}
          className="size-5 hover:text-danger"
          onClick={(event) => {
            event.stopPropagation();
            setDiscarding({ files: [entry] });
          }}
        >
          <Trash2 size={12} />
        </IconButton>
        <IconButton
          label={t("staging.stage")}
          className="size-5"
          onClick={(event) => {
            event.stopPropagation();
            void staging.stage(path, [entry.path]);
          }}
        >
          <Plus size={13} />
        </IconButton>
      </>
    );
  };

  const folderActionsFor = (group: Group) => {
    if (group === "conflicted") return undefined;
    if (group === "staged") {
      return (files: StatusEntry[]) => (
        <IconButton
          label={t("staging.unstageFolder")}
          className="size-5"
          onClick={(event) => {
            event.stopPropagation();
            void staging.unstage(
              path,
              files.map((f) => f.path),
            );
          }}
        >
          <Minus size={13} />
        </IconButton>
      );
    }
    return (files: StatusEntry[]) => (
      <>
        <IconButton
          label={t("staging.discardFolder")}
          className="size-5 hover:text-danger"
          onClick={(event) => {
            event.stopPropagation();
            setDiscarding({ files });
          }}
        >
          <Trash2 size={12} />
        </IconButton>
        <IconButton
          label={t("staging.stageFolder")}
          className="size-5"
          onClick={(event) => {
            event.stopPropagation();
            void staging.stage(
              path,
              files.map((f) => f.path),
            );
          }}
        >
          <Plus size={13} />
        </IconButton>
      </>
    );
  };

  const section = (
    group: Group,
    title: string,
    action: ReactNode,
    count: number,
  ) => {
    const entries = of(group);
    if (count === 0) return null;
    return (
      <section key={group} aria-label={title}>
        <h3 className="flex h-7 items-center gap-2 px-3 text-xs font-semibold text-muted">
          <span className="flex-1">{title}</span>
          <span>{count}</span>
          {action}
        </h3>
        <ul>
          <FileList
            items={entries}
            view={view}
            folderActions={folderActionsFor(group)}
            renderFile={(entry, indent) => {
              const source: DiffSource =
                group === "staged" ? { kind: "staged" } : { kind: "unstaged" };
              const siblings = (
                group === "staged"
                  ? ordered(of("staged"))
                  : [...ordered(of("unstaged")), ...ordered(of("untracked"))]
              ).map((e) => e.path);
              return (
                <EntryRow
                  key={`${group}:${entry.path}`}
                  group={group}
                  entry={entry}
                  indent={indent}
                  nameOnly={view === "tree"}
                  actions={actionsFor(group, entry)}
                  current={
                    target?.file === entry.path &&
                    sameSource(target.source, source)
                  }
                  open={
                    group === "conflicted"
                      ? null
                      : () => {
                          openDiff(path, {
                            file: entry.path,
                            source,
                            siblings,
                          });
                        }
                  }
                />
              );
            }}
          />
        </ul>
      </section>
    );
  };

  const untrackedToDelete =
    discarding?.files.filter((f) => f.untracked).length ?? 0;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-subtle px-3">
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-muted">
          {changes.total === 0
            ? t("workingTree.titleNone")
            : head?.kind === "branch"
              ? t("workingTree.title", {
                  count: changes.total,
                  branch: head.name,
                })
              : t("workingTree.titleDetached", { count: changes.total })}
        </h2>
        <FileViewToggle />
        <IconButton
          label={t("staging.discardAll")}
          className="hover:text-danger"
          disabled={unstagedFiles.length === 0}
          onClick={() => {
            setDiscarding({ files: unstagedFiles });
          }}
        >
          <Trash2 size={14} />
        </IconButton>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto pb-2 outline-none"
        tabIndex={0}
        aria-label={t("files.list")}
        onKeyDown={onRowListKeyDown}
      >
        {changes.total === 0 ? (
          <p className="p-4 text-center text-muted">{t("workingTree.clean")}</p>
        ) : null}
        {section(
          "conflicted",
          t("workingTree.groups.conflicted"),
          null,
          changes.conflicted,
        )}
        {section(
          "unstaged",
          t("workingTree.groups.unstaged"),
          <Button
            className="h-5 px-1.5 text-[11px]"
            onClick={() => void staging.stageAll(path)}
          >
            {t("staging.stageAll")}
          </Button>,
          changes.unstaged,
        )}
        {section(
          "untracked",
          t("workingTree.groups.untracked"),
          changes.unstaged === 0 ? (
            <Button
              className="h-5 px-1.5 text-[11px]"
              onClick={() => void staging.stageAll(path)}
            >
              {t("staging.stageAll")}
            </Button>
          ) : null,
          changes.untracked,
        )}
        {section(
          "staged",
          t("workingTree.groups.staged"),
          <Button
            className="h-5 px-1.5 text-[11px]"
            onClick={() => void staging.unstageAll(path)}
          >
            {t("staging.unstageAll")}
          </Button>,
          changes.staged,
        )}
        {truncated ? (
          <p className="px-3 pt-2 text-xs text-muted">
            {t("workingTree.truncated", {
              shown: changes.entries.length,
              total: changes.total,
            })}
          </p>
        ) : null}
      </div>
      <CommitForm path={path} staged={changes.staged} canAmend={canAmend} />
      {discarding ? (
        <ConfirmDialog
          title={t("staging.discardTitle", { count: discarding.files.length })}
          confirmLabel={t("staging.discardConfirm")}
          danger
          busy={busy}
          onConfirm={confirmDiscard}
          onCancel={() => {
            setDiscarding(null);
          }}
        >
          <p>{t("staging.discardText")}</p>
          {untrackedToDelete > 0 ? (
            <p className="mt-2 text-danger">
              {t("staging.discardDeletes", { count: untrackedToDelete })}
            </p>
          ) : null}
          <ul className="mt-2 max-h-40 overflow-y-auto font-mono text-xs text-muted">
            {discarding.files.slice(0, 50).map((file) => (
              <li key={file.path} className="truncate">
                {file.untracked ? "+ " : "~ "}
                {file.path}
              </li>
            ))}
            {discarding.files.length > 50 ? (
              <li>… {discarding.files.length - 50}</li>
            ) : null}
          </ul>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
