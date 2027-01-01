import { ChevronDown, ChevronRight, Trash2, TriangleAlert } from "lucide-react";
import {
  memo,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { staging } from "../../app/stagingActions";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { ContextMenu, type MenuItem } from "../../components/ui/ContextMenu";
import { useStashDialogs } from "../../stores/stashDialogs";
import { useConflicts } from "../../stores/conflicts";
import { operationActions } from "../../app/operationActions";
import { ipc } from "../../services/ipc";
import { operationLabel } from "../../utils/git";
import { IconButton } from "../../components/ui/IconButton";
import type { Changes } from "../../types/generated/Changes";
import type { StatusEntry } from "../../types/generated/StatusEntry";
import {
  type ChangeMark,
  ChangeIcon,
  ChangeSummary,
} from "../../components/files/ChangeIcon";
import { FileIcon } from "../../components/files/FileIcon";
import { HeightHandle } from "../../components/ui/HeightHandle";
import {
  DEFAULT_SETTINGS,
  PANEL_LIMITS,
  clamp,
} from "../../stores/settingsModel";
import { beginDrag } from "../../utils/drag";
import { splitPath } from "../../utils/paths";
import { CommitForm } from "../staging/CommitForm";
import { FileList, FileViewToggle, LAZY_ROW } from "../../components/files/FileList";
import { useRepoState } from "../../stores/repoState";
import { openFileView } from "../../stores/fileView";
import { useEditor } from "../../stores/editor";
import { useSettings } from "../../stores/settings";
import { treeOrder } from "../../utils/fileTree";
import {
  EMPTY_SELECTION,
  type Selection,
  clickSelection,
} from "../../utils/selection";
import { onRowListKeyDown } from "../../utils/listKeys";
import { pathsFor, sameSource, useDiff } from "../../stores/diff";
import type { DiffSource } from "../../types/generated/DiffSource";

type Group = "conflicted" | "unstaged" | "staged";

/** How a file of a group is marked: its change in that group. */
function markFor(group: Group, entry: StatusEntry): ChangeMark {
  if (group === "conflicted") return "conflict";
  if (group === "staged") return entry.index ?? "modified";
  if (entry.untracked) return "untracked";
  return entry.worktree ?? "modified";
}

/** Unstaged files include untracked ones, as in the reference. */
function inGroup(group: Group, entry: StatusEntry): boolean {
  switch (group) {
    case "conflicted":
      return entry.conflict !== null;
    case "staged":
      return entry.index !== null;
    case "unstaged":
      return entry.worktree !== null || entry.untracked;
  }
}

/** A pending discard waiting for confirmation. */
interface Discard {
  files: StatusEntry[];
}

interface RowProps {
  group: Group;
  entry: StatusEntry;
  current: boolean;
  /** Part of a multiple selection (Ctrl or Shift click). */
  selected: boolean;
  indent: number;
  /** Show only the file name; the folder is shown by the tree. */
  nameOnly: boolean;
  /** Always the same object, so that a click does not draw every row again. */
  on: RowActions;
}

interface RowActions {
  click: (group: Group, entry: StatusEntry, event: MouseEvent) => void;
  menu: (group: Group, entry: StatusEntry, x: number, y: number) => void;
  /** The button of a hovered row: stage, unstage or resolve. */
  act: (group: Group, entry: StatusEntry) => void;
}

/** Entries are read anew with each refresh: the same file is the same row. */
function sameRow(a: RowProps, b: RowProps): boolean {
  return (
    a.group === b.group &&
    a.current === b.current &&
    a.selected === b.selected &&
    a.indent === b.indent &&
    a.nameOnly === b.nameOnly &&
    a.on === b.on &&
    (a.entry === b.entry || JSON.stringify(a.entry) === JSON.stringify(b.entry))
  );
}

/**
 * The button shown on a hovered row: "Stage file" / "Unstage file" (or
 * folder). Discarding is only in the context menu, away from a quick click.
 */
function StageButton({
  label,
  remove,
  onClick,
}: {
  label: string;
  remove: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`h-5 shrink-0 rounded border px-1.5 text-[11px] font-medium leading-none ${
        remove
          ? "border-danger bg-danger/15 text-fg hover:bg-danger/30"
          : "border-success bg-success/15 text-fg hover:bg-success/30"
      }`}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {label}
    </button>
  );
}

const EntryRow = memo(function EntryRow({
  group,
  entry,
  current,
  selected,
  indent,
  nameOnly,
  on,
}: RowProps) {
  const { t } = useTranslation();
  const act = () => {
    on.act(group, entry);
  };
  const [directory, file] = splitPath(entry.path);
  const title = entry.origPath
    ? `${entry.origPath} → ${entry.path}`
    : entry.path;
  return (
    <li
      className={`${LAZY_ROW} group flex h-6 cursor-pointer select-none items-center gap-2 pr-3 text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent ${current || selected ? "bg-selection" : "hover:bg-raised"}`}
      style={{ paddingLeft: indent }}
      title={title}
      data-row="file"
      tabIndex={-1}
      onMouseDown={(event) => {
        // Shift and Ctrl clicks select files, not text.
        if (event.shiftKey || event.ctrlKey) event.preventDefault();
      }}
      onClick={(event) => {
        on.click(group, entry, event);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        on.menu(group, entry, event.clientX, event.clientY);
      }}
    >
      <ChangeIcon mark={markFor(group, entry)} />
      <FileIcon path={entry.path} />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-fg">{file}</span>
        {directory && !nameOnly ? (
          <span className="ml-1.5 text-muted">{directory}</span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
        {group === "conflicted" ? (
          <button
            type="button"
            className="h-5 shrink-0 rounded border border-caution bg-caution/15 px-1.5 text-[11px] font-medium leading-none text-fg hover:bg-caution/30"
            onClick={(event) => {
              event.stopPropagation();
              act();
            }}
          >
            {t("conflicts.resolveButton")}
          </button>
        ) : (
          <StageButton
            label={t(
              group === "staged"
                ? "staging.unstageFileButton"
                : "staging.stageFileButton",
            )}
            remove={group === "staged"}
            onClick={act}
          />
        )}
      </span>
    </li>
  );
}, sameRow);

interface WorkingTreePanelProps {
  path: string;
  changes: Changes | null;
  canAmend: boolean;
}

/** One list of the panel: a header bar that folds the list, and the list itself. */
/**
 * The divider between the unstaged and staged files: dragging it shares
 * their height differently; a double click shares it equally again.
 */
function ListSplitter({
  label,
  top,
  bottom,
  split,
  onPreview,
  onCommit,
}: {
  label: string;
  top: () => HTMLElement | null;
  bottom: () => HTMLElement | null;
  /** Percent of the height for the upper list. */
  split: number;
  onPreview: (split: number) => void;
  onCommit: (split: number) => void;
}) {
  const drag = useRef<{ from: number; to: number; current: number } | null>(
    null,
  );
  const endSelection = useRef<(() => void) | null>(null);
  const share = (y: number) => {
    const state = drag.current;
    if (!state || state.to <= state.from) return split;
    return clamp(
      ((y - state.from) / (state.to - state.from)) * 100,
      PANEL_LIMITS.stagingSplit,
    );
  };
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={split}
      aria-valuemin={PANEL_LIMITS.stagingSplit.min}
      aria-valuemax={PANEL_LIMITS.stagingSplit.max}
      tabIndex={-1}
      className="group flex h-2 shrink-0 cursor-row-resize touch-none items-center justify-center"
      onPointerDown={(event) => {
        const upper = top()?.getBoundingClientRect();
        const lower = bottom()?.getBoundingClientRect();
        if (event.button !== 0 || !upper || !lower) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        endSelection.current?.();
        endSelection.current = beginDrag("row-resize");
        drag.current = { from: upper.top, to: lower.bottom, current: split };
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        drag.current.current = share(event.clientY);
        onPreview(drag.current.current);
      }}
      onPointerUp={() => {
        endSelection.current?.();
        endSelection.current = null;
        const state = drag.current;
        drag.current = null;
        if (state) onCommit(state.current);
      }}
      onPointerCancel={() => {
        endSelection.current?.();
        endSelection.current = null;
        drag.current = null;
      }}
      onDoubleClick={() => {
        onCommit(DEFAULT_SETTINGS.stagingSplit);
      }}
    >
      <div className="h-1 w-16 rounded bg-subtle transition-colors group-hover:bg-accent" />
    </div>
  );
}

function Section({
  title,
  count,
  open,
  onToggle,
  action,
  grow,
  weight,
  sectionRef,
  children,
}: {
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  action: ReactNode;
  /** Takes a share of the free height when open; otherwise sized to its content. */
  grow: boolean;
  /** Its share of the free height against the other growing sections. */
  weight?: number;
  sectionRef?: (element: HTMLElement | null) => void;
  children: ReactNode;
}) {
  return (
    <section
      ref={sectionRef}
      aria-label={title}
      className={`flex min-h-0 flex-col ${open && grow ? "flex-1 basis-0" : "shrink-0"}`}
      style={
        open && grow && weight !== undefined ? { flexGrow: weight } : undefined
      }
    >
      <h3 className="flex h-8 shrink-0 items-center gap-1.5 border-y border-subtle bg-raised pl-1.5 pr-2 text-xs font-semibold text-fg">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1 text-left hover:text-accent"
          onClick={onToggle}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span className="truncate">
            {title} <span className="font-normal text-muted">({count})</span>
          </span>
        </button>
        {action}
      </h3>
      {open ? (
        <ul className="min-h-0 flex-1 overflow-y-auto py-1">{children}</ul>
      ) : null}
    </section>
  );
}

/** Right panel for uncommitted changes: staging, discarding and the commit form (STAGE-1..5). */
export function WorkingTreePanel(props: WorkingTreePanelProps) {
  const { t } = useTranslation();
  const { changes } = props;
  return changes ? (
    <ChangesPanel {...props} changes={changes} />
  ) : (
    <p className="p-4 text-muted">{t("workingTree.bare")}</p>
  );
}

function ChangesPanel({
  path,
  changes,
  canAmend,
}: WorkingTreePanelProps & { changes: Changes }) {
  const { t } = useTranslation();
  const [discarding, setDiscarding] = useState<Discard | null>(null);
  const target = useDiff((state) => state.targets[path]);
  const openDiff = useDiff((state) => state.open);
  const [busy, setBusy] = useState(false);
  const view = useSettings((state) => state.fileListView);
  const commitHeight = useSettings((state) => state.commitHeight);
  const stagingSplit = useSettings((state) => state.stagingSplit);
  const unstagedRef = useRef<HTMLElement | null>(null);
  const stagedRef = useRef<HTMLElement | null>(null);
  const updateSettings = useSettings((state) => state.update);
  const previewSettings = useSettings((state) => state.preview);
  const head = useRepoState((state) => state.repos[path]?.snapshot?.head);
  const [folded, setFolded] = useState<ReadonlySet<Group>>(new Set());
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    items: () => MenuItem[];
  } | null>(null);
  const [deleting, setDeleting] = useState<StatusEntry | null>(null);
  const [markAll, setMarkAll] = useState(false);
  const openStash = useStashDialogs((state) => state.open);
  const openConflict = useConflicts((state) => state.open);
  const operation = useRepoState(
    (state) => state.repos[path]?.snapshot?.info.operation ?? null,
  );
  /** First line of the message Git prepared, e.g. "Merge branch 'origin/prod' into test". */
  const [operationTitle, setOperationTitle] = useState<string | null>(null);
  const operationKind = operation?.kind ?? null;
  useEffect(() => {
    if (!operationKind) return;
    let live = true;
    ipc.opMessage(path).then(
      (message) => {
        if (live) setOperationTitle(message?.split("\n")[0] ?? null);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [path, operationKind]);
  /** Files chosen with Ctrl or Shift click; one list at a time. */
  const [selection, setSelection] = useState<{
    group: Group;
    chosen: Selection;
  } | null>(null);
  const closeMenu = useCallback(() => {
    setMenu(null);
  }, []);
  /** What the rows do, as of the last drawing. */
  const latest = useRef<RowActions | null>(null);
  const on = useMemo<RowActions>(
    () => ({
      click: (...args) => latest.current?.click(...args),
      menu: (...args) => latest.current?.menu(...args),
      act: (...args) => latest.current?.act(...args),
    }),
    [],
  );

  const truncated = changes.entries.length < changes.total;
  const of = (group: Group) =>
    changes.entries.filter((entry) => inGroup(group, entry));
  const ordered = (files: StatusEntry[]) =>
    view === "tree" ? treeOrder(files) : files;
  const unstagedFiles = of("unstaged");
  const stagedFiles = of("staged");
  const conflicted = of("conflicted");

  const toggle = (group: Group) => {
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(group)) next.add(group);
      return next;
    });
  };

  const confirmDiscard = () => {
    if (!discarding) return;
    setBusy(true);
    void staging
      .discard(
        path,
        pathsFor(discarding.files, "unstaged"),
      )
      .finally(() => {
        setBusy(false);
        setDiscarding(null);
        setSelection(null);
      });
  };

  const folderActionsFor = (group: Group) => {
    if (group === "conflicted") return undefined;
    const paths = (files: StatusEntry[]) => pathsFor(files, group);
    if (group === "staged") {
      return (files: StatusEntry[]) =>
        (
        <StageButton
          label={t("staging.unstageFolderButton")}
          remove={true}
          onClick={() => void staging.unstage(path, paths(files))}
        />
      );
    }
    return (files: StatusEntry[]) =>
      (
        <StageButton
          label={t("staging.stageFolderButton")}
          remove={false}
          onClick={() => void staging.stage(path, paths(files))}
        />
      );
  };

  /** Files of the multiple selection that are still in the group. */
  const selected = (group: Group): StatusEntry[] =>
    selection?.group === group
      ? of(group).filter((entry) => selection.chosen.paths.has(entry.path))
      : [];

  /** The menu of several selected files. */
  const multiMenuItems = (group: Group, files: StatusEntry[]): MenuItem[] => {
    const count = files.length;
    const paths = pathsFor(files, group === "staged" ? "staged" : "unstaged");
    const done = () => {
      setSelection(null);
    };
    const items: MenuItem[] = [];
    if (group === "staged") {
      items.push({
        label: t("files.multi.unstage", { count }),
        onSelect: () => {
          done();
          void staging.unstage(path, paths);
        },
      });
    } else {
      const untracked = files.filter((f) => f.untracked);
      items.push(
        {
          label: t("files.multi.stage", { count }),
          onSelect: () => {
            done();
            void staging.stage(path, paths);
          },
        },
        {
          label: t("files.multi.discard", { count }),
          danger: true,
          onSelect: () => {
            setDiscarding({ files });
          },
        },
        {
          label: t("files.multi.ignore", { count: untracked.length }),
          onSelect:
            untracked.length > 0
              ? () => {
                  done();
                  void staging.ignoreFiles(
                    path,
                    untracked.map((f) => f.path),
                  );
                }
              : undefined,
        },
      );
    }
    items.push(
      {
        label: t("files.multi.stash", { count }),
        onSelect: () => {
          done();
          openStash(path, { kind: "create", paths });
        },
      },
      {
        label: t("files.multi.patch", { count }),
        onSelect: () => {
          done();
          void staging.savePatch(path, paths, group === "staged");
        },
        separatorBefore: true,
      },
    );
    return items;
  };

  /** The file menu, as in the reference. */
  const menuItems = (group: Group, entry: StatusEntry): MenuItem[] => {
    if (group === "conflicted") {
      const names =
        operation?.kind === "rebase"
          ? {
              ours: t("conflicts.sides.upstream"),
              theirs: t("conflicts.sides.yourCommit"),
            }
          : {
              ours: t("conflicts.sides.current"),
              theirs: t("conflicts.sides.incoming"),
            };
      return [
        {
          label: t("conflicts.open"),
          onSelect: () => {
            openConflict(path, entry.path);
          },
        },
        {
          label: t("conflicts.takeFile", { side: names.ours }),
          separatorBefore: true,
          onSelect: () => void operationActions.take(path, entry.path, "ours"),
        },
        {
          label: t("conflicts.takeFile", { side: names.theirs }),
          onSelect: () =>
            void operationActions.take(path, entry.path, "theirs"),
        },
        {
          label: t("files.menu.copyPath"),
          separatorBefore: true,
          onSelect: () => {
            staging.copyPath(path, entry.path);
          },
        },
      ];
    }
    const chosen = selected(group);
    if (chosen.length > 1 && chosen.some((e) => e.path === entry.path)) {
      return multiMenuItems(group, chosen);
    }
    const own = pathsFor([entry], group);
    const [directory, name] = splitPath(entry.path);
    const dot = name.lastIndexOf(".");
    const extension = dot > 0 ? name.slice(dot + 1) : "";
    const folder = directory.replace(/\/$/, "");
    const exists =
      (group === "staged"
        ? entry.worktree
        : (entry.worktree ?? entry.index)) !== "deleted";
    const ignore: MenuItem[] = [
      {
        label: t("files.menu.ignoreFile", { name }),
        onSelect: () =>
          void staging.ignore(path, { kind: "file", path: entry.path }),
      },
    ];
    if (extension) {
      ignore.push({
        label: t("files.menu.ignoreExtension", { extension }),
        onSelect: () =>
          void staging.ignore(path, { kind: "extension", extension }),
      });
    }
    if (folder) {
      ignore.push({
        label: t("files.menu.ignoreFolder", { folder: `${folder}/` }),
        onSelect: () =>
          void staging.ignore(path, { kind: "folder", path: folder }),
      });
    }
    const items: MenuItem[] = [
      group === "staged"
        ? {
            label: t("staging.unstage"),
            onSelect: () => void staging.unstage(path, pathsFor([entry], "staged")),
          }
        : {
            label: t("staging.stage"),
            onSelect: () => void staging.stage(path, pathsFor([entry], "unstaged")),
          },
    ];
    if (group === "unstaged") {
      items.push({
        label: t("staging.discard"),
        danger: true,
        onSelect: () => {
          setDiscarding({ files: [entry] });
        },
      });
    }
    if (entry.untracked)
      items.push({ label: t("files.menu.ignore"), children: ignore });
    items.push(
      {
        label: t("files.menu.stashFile"),
        onSelect: () => {
          openStash(path, { kind: "create", paths: own });
        },
      },
      {
        label: t("files.menu.open"),
        separatorBefore: true,
        onSelect: exists
          ? () => void staging.open(path, entry.path, false)
          : undefined,
      },
      {
        label: t("files.menu.showInFolder"),
        onSelect: () => void staging.open(path, entry.path, true),
      },
      {
        label: t("files.menu.copyPath"),
        separatorBefore: true,
        onSelect: () => {
          staging.copyPath(path, entry.path);
        },
      },
      {
        label: t("files.menu.copyName"),
        onSelect: () => {
          staging.copyText(name, t("files.menu.copiedName"));
        },
      },
      {
        label: t("files.menu.createPatch"),
        onSelect: () =>
          void staging.savePatch(path, own, group === "staged"),
      },
      {
        label: t("fileView.menu.history"),
        separatorBefore: true,
        onSelect: entry.untracked
          ? undefined
          : () => {
              openFileView(path, entry.path, "history");
            },
      },
      {
        label: t("fileView.menu.blame"),
        onSelect:
          entry.untracked || !exists
            ? undefined
            : () => {
                openFileView(path, entry.path, "blame");
              },
      },
      {
        label: t("files.menu.edit"),
        separatorBefore: true,
        onSelect: exists
          ? () => {
              useEditor.getState().open(path, entry.path);
            }
          : undefined,
      },
      {
        label: t("files.menu.delete"),
        danger: true,
        onSelect: exists
          ? () => {
              setDeleting(entry);
            }
          : undefined,
      },
    );
    return items;
  };

  /** The menu of a folder in the tree; it acts on the folder's files in this list. */
  const folderMenuItems = (
    group: Group,
    folder: string,
    files: StatusEntry[],
  ): MenuItem[] => {
    const open: MenuItem = {
      label: t("files.menu.openFolder"),
      onSelect: () => void staging.openFolder(path, folder),
    };
    const copy: MenuItem[] = [
      {
        label: t("files.menu.copyFolderPath"),
        separatorBefore: true,
        onSelect: () => {
          staging.copyText(
            `${path.replace(/\/+$/, "")}/${folder}`,
            t("files.menu.copiedFolderPath"),
          );
        },
      },
      {
        label: t("files.menu.copyFolderName"),
        onSelect: () => {
          staging.copyText(
            folder.split("/").pop() ?? folder,
            t("files.menu.copiedFolderName"),
          );
        },
      },
    ];
    if (group === "conflicted") return [open, ...copy];
    const paths = pathsFor(files, group);
    const items: MenuItem[] =
      group === "staged"
        ? [
            {
              label: t("staging.unstageFolder"),
              onSelect: () => void staging.unstage(path, paths),
            },
          ]
        : [
            {
              label: t("staging.stageFolder"),
              onSelect: () => void staging.stage(path, paths),
            },
            {
              label: t("staging.discardFolder"),
              danger: true,
              onSelect: () => {
                setDiscarding({ files });
              },
            },
            {
              label: t("files.menu.ignoreFolder", { folder: `${folder}/` }),
              // Git goes on showing changes of tracked files in an ignored folder.
              onSelect: files.some((f) => f.untracked)
                ? () =>
                    void staging.ignore(path, { kind: "folder", path: folder })
                : undefined,
            },
          ];
    return [
      ...items,
      {
        label: t("files.menu.stashFolder"),
        onSelect: () => {
          openStash(path, { kind: "create", paths });
        },
      },
      {
        label: t("files.menu.createPatchFolder"),
        onSelect: () =>
          void staging.savePatch(path, paths, group === "staged", folder),
      },
      { ...open, separatorBefore: true },
      ...copy,
    ];
  };

  const click: RowActions["click"] = (group, entry, event) => {
    if (group === "conflicted") {
      openConflict(path, entry.path);
      return;
    }
    const siblings = ordered(of(group)).map((e) => e.path);
    const modifiers = {
      ctrl: event.ctrlKey || event.metaKey,
      shift: event.shiftKey,
    };
    const base =
      selection?.group === group ? selection.chosen : EMPTY_SELECTION;
    setSelection({
      group,
      chosen: clickSelection(base, entry.path, siblings, modifiers),
    });
    // Ctrl and Shift only change the selection; a plain click also opens the diff.
    if (!modifiers.ctrl && !modifiers.shift) {
      openDiff(path, { file: entry.path, source: { kind: group }, siblings });
    }
  };
  const openRowMenu: RowActions["menu"] = (group, entry, x, y) => {
    // A right click outside the selection acts on that file alone.
    if (!selected(group).some((e) => e.path === entry.path)) {
      setSelection({
        group,
        chosen: clickSelection(
          EMPTY_SELECTION,
          entry.path,
          ordered(of(group)).map((e) => e.path),
          { ctrl: false, shift: false },
        ),
      });
    }
    setMenu({ x, y, items: () => menuItems(group, entry) });
  };
  const act: RowActions["act"] = (group, entry) => {
    if (group === "conflicted") openConflict(path, entry.path);
    else if (group === "staged")
      void staging.unstage(path, pathsFor([entry], "staged"));
    else void staging.stage(path, pathsFor([entry], "unstaged"));
  };
  useLayoutEffect(() => {
    latest.current = { click, menu: openRowMenu, act };
  });

  const list = (group: Group, entries: StatusEntry[]) => {
    const source: DiffSource =
      group === "staged" ? { kind: "staged" } : { kind: "unstaged" };
    return (
      <FileList
        items={entries}
        view={view}
        folderActions={folderActionsFor(group)}
        folderSummary={(files) => (
          <ChangeSummary marks={files.map((f) => markFor(group, f))} />
        )}
        onFolderMenu={(x, y, folder, files) => {
          setMenu({
            x,
            y,
            items: () => folderMenuItems(group, folder, files),
          });
        }}
        renderFile={(entry, indent) => (
          <EntryRow
            key={`${group}:${entry.path}`}
            group={group}
            entry={entry}
            indent={indent}
            nameOnly={view === "tree"}
            current={
              target?.file === entry.path && sameSource(target.source, source)
            }
            selected={
              selection?.group === group &&
              selection.chosen.paths.size > 1 &&
              selection.chosen.paths.has(entry.path)
            }
            on={on}
          />
        )}
      />
    );
  };

  const untrackedToDelete =
    discarding?.files.filter((f) => f.untracked || f.worktree === "added")
      .length ?? 0;

  return (
    <div className="flex h-full flex-col">
      {!operation && conflicted.length > 0 ? (
        // Conflicts left by applying a stash: no operation to continue.
        <div className="shrink-0 border-b border-caution bg-caution/10 px-3 py-2 text-center text-xs">
          <p className="flex items-center justify-center gap-1.5 font-semibold text-fg">
            <TriangleAlert size={14} className="text-caution" />
            {t("operations.stashConflicts")}
          </p>
          <p className="mt-0.5 text-muted">
            {t("operations.stashConflictsHint")}
          </p>
        </div>
      ) : null}
      {operation ? (
        <div className="shrink-0 border-b border-caution bg-caution/10 px-3 py-2 text-center text-xs">
          <p className="flex items-center justify-center gap-1.5 font-semibold text-fg">
            <TriangleAlert size={14} className="text-caution" />
            {conflicted.length > 0
              ? t("operations.conflictsDetected", {
                  operation: operationLabel(operation, t),
                })
              : operationLabel(operation, t)}
          </p>
          {operationTitle ? (
            <p className="mt-0.5 truncate text-muted">{operationTitle}</p>
          ) : null}
        </div>
      ) : null}
      <div className="flex h-9 shrink-0 items-center gap-1 px-3">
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
      {/* Both lists share the height left by the commit form; Up and Down move across them. */}
      <div
        className="flex min-h-0 flex-1 flex-col outline-none"
        tabIndex={0}
        aria-label={t("files.list")}
        onKeyDown={onRowListKeyDown}
      >
        {conflicted.length > 0 ? (
          <Section
            title={t("workingTree.groups.conflicted")}
            count={conflicted.length}
            open={!folded.has("conflicted")}
            onToggle={() => {
              toggle("conflicted");
            }}
            action={
              <Button
                className="h-5 border border-caution bg-caution/15 px-1.5 text-[11px] text-fg hover:bg-caution/30"
                onClick={() => {
                  setMarkAll(true);
                }}
              >
                {t("conflicts.markAllResolved")}
              </Button>
            }
            grow
            // A share like the other lists (whose weights add up to 100), not
            // the default 1 that left it no height at all.
            weight={50}
          >
            {list("conflicted", conflicted)}
          </Section>
        ) : null}
        <Section
          title={t("workingTree.groups.unstaged")}
          count={changes.unstaged + changes.untracked}
          open={!folded.has("unstaged")}
          onToggle={() => {
            toggle("unstaged");
          }}
          grow
          weight={stagingSplit}
          sectionRef={(element) => {
            unstagedRef.current = element;
          }}
          action={
            <Button
              className="h-5 border border-success bg-success/15 px-1.5 text-[11px] text-fg hover:bg-success/30"
              disabled={unstagedFiles.length === 0}
              onClick={() => void staging.stageAll(path)}
            >
              {t("staging.stageAll")}
            </Button>
          }
        >
          {list("unstaged", unstagedFiles)}
        </Section>
        {folded.has("unstaged") || folded.has("staged") ? (
          <div className="h-2 shrink-0" aria-hidden />
        ) : (
          <ListSplitter
            label={t("workingTree.resizeLists")}
            top={() => unstagedRef.current}
            bottom={() => stagedRef.current}
            split={stagingSplit}
            onPreview={(split) => {
              previewSettings({ stagingSplit: split });
            }}
            onCommit={(split) => {
              updateSettings({ stagingSplit: split });
            }}
          />
        )}
        <Section
          title={
            operation
              ? t("workingTree.groups.resolved")
              : t("workingTree.groups.staged")
          }
          count={changes.staged}
          open={!folded.has("staged")}
          onToggle={() => {
            toggle("staged");
          }}
          grow
          weight={100 - stagingSplit}
          sectionRef={(element) => {
            stagedRef.current = element;
          }}
          action={
            <Button
              className="h-5 border border-danger bg-danger/15 px-1.5 text-[11px] text-fg hover:bg-danger/30"
              disabled={stagedFiles.length === 0}
              onClick={() => void staging.unstageAll(path)}
            >
              {t("staging.unstageAll")}
            </Button>
          }
        >
          {list("staged", stagedFiles)}
        </Section>
        {truncated ? (
          <p className="shrink-0 px-3 py-1 text-xs text-muted">
            {t("workingTree.truncated", {
              shown: changes.entries.length,
              total: changes.total,
            })}
          </p>
        ) : null}
        {/* With both lists folded, the free space stays above the commit form. */}
        {folded.has("unstaged") && folded.has("staged") ? (
          <div className="flex-1" aria-hidden />
        ) : null}
      </div>
      <HeightHandle
        label={t("workingTree.resizeCommit")}
        height={commitHeight}
        limits={PANEL_LIMITS.commit}
        defaultHeight={DEFAULT_SETTINGS.commitHeight}
        onPreview={(height) => {
          previewSettings({ commitHeight: height });
        }}
        onCommit={(height) => {
          updateSettings({ commitHeight: height });
        }}
      />
      <CommitForm
        path={path}
        staged={changes.staged}
        canAmend={canAmend}
        height={commitHeight}
      />
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items()}
          onClose={closeMenu}
        />
      ) : null}
      {markAll ? (
        <ConfirmDialog
          title={t("conflicts.markAllTitle", { count: conflicted.length })}
          confirmLabel={t("conflicts.markAllResolved")}
          onConfirm={() => {
            setMarkAll(false);
            void staging.stage(
              path,
              conflicted.map((entry) => entry.path),
            );
          }}
          onCancel={() => {
            setMarkAll(false);
          }}
        >
          <p>{t("conflicts.markAllText")}</p>
        </ConfirmDialog>
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title={t("files.menu.deleteTitle", {
            name: splitPath(deleting.path)[1],
          })}
          confirmLabel={t("files.menu.deleteConfirm")}
          danger
          busy={busy}
          onConfirm={() => {
            setBusy(true);
            void staging.remove(path, deleting.path).finally(() => {
              setBusy(false);
              setDeleting(null);
            });
          }}
          onCancel={() => {
            setDeleting(null);
          }}
        >
          <p>
            {t(
              deleting.untracked
                ? "files.menu.deleteUntracked"
                : "files.menu.deleteTracked",
            )}
          </p>
          <p className="mt-2 break-all font-mono text-xs text-muted">
            {deleting.path}
          </p>
        </ConfirmDialog>
      ) : null}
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
                {file.untracked || file.worktree === "added" ? "+ " : "~ "}
                {pathsFor([file], "unstaged").reverse().join(" → ")}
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
