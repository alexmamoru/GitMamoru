import {
  ChevronDown,
  ChevronRight,
  FolderTree,
  List,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useSettings } from "../../stores/settings";

import type { FileListView } from "../../stores/settingsModel";
import { type TreeNode, buildFileTree } from "../../utils/fileTree";

/**
 * For rows 24 px high in lists that can have thousands: those out of sight
 * are not laid out or painted, but stay there for the keyboard.
 */
export const LAZY_ROW =
  "[content-visibility:auto] [contain-intrinsic-size:auto_24px]";

/** Left padding of a row at `depth` in the tree. */
function indentOf(depth: number): number {
  return 12 + depth * 14;
}

interface FileListProps<T extends { path: string }> {
  items: readonly T[];
  view: FileListView;
  /** Renders one file row; `indent` is its left padding in pixels. */
  renderFile: (item: T, indent: number) => ReactNode;
  /** Buttons shown on a folder row when it is hovered, e.g. stage the folder. */
  folderActions?: (files: T[]) => ReactNode;
  /** Shown after a folder's name, e.g. counts of its changes. */
  folderSummary?: (files: T[]) => ReactNode;
  /** A right click on a folder row, at the given place of the window. */
  onFolderMenu?: (x: number, y: number, folder: string, files: T[]) => void;
}

/** A list of changed files, flat (full paths) or as a folder tree. */
export function FileList<T extends { path: string }>({
  items,
  view,
  renderFile,
  folderActions,
  folderSummary,
  onFolderMenu,
}: FileListProps<T>) {
  const tree = useMemo(
    () => (view === "tree" ? buildFileTree(items) : null),
    [items, view],
  );
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  if (!tree) return <>{items.map((item) => renderFile(item, indentOf(0)))}</>;

  const toggle = (path: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  };

  const render = (nodes: TreeNode<T>[], depth: number): ReactNode[] =>
    nodes.flatMap((node) => {
      if (node.kind === "file") return [renderFile(node.item, indentOf(depth))];
      const open = !collapsed.has(node.path);
      return [
        // A folder is a heading over its files, as in the reference: no
        // folder icon, a muted name, and it never takes the focus or the
        // selection from the files (keyboard navigation skips it).
        <li
          key={`dir:${node.path}`}
          className="group flex h-6 cursor-pointer select-none items-center gap-1 pr-3 text-xs text-muted hover:text-fg"
          style={{ paddingLeft: indentOf(depth) - 4 }}
          title={node.path}
          aria-expanded={open}
          onMouseDown={(event) => {
            // Keep the focus where it is (the list or a file).
            event.preventDefault();
          }}
          onClick={() => {
            toggle(node.path);
          }}
          onContextMenu={
            onFolderMenu
              ? (event) => {
                  event.preventDefault();
                  onFolderMenu(
                    event.clientX,
                    event.clientY,
                    node.path,
                    node.files,
                  );
                }
              : undefined
          }
        >
          {open ? (
            <ChevronDown size={12} className="shrink-0" />
          ) : (
            <ChevronRight size={12} className="shrink-0" />
          )}
          <span className="min-w-0 truncate">{node.name}</span>
          {folderSummary ? (
            <span className="ml-2 shrink-0">{folderSummary(node.files)}</span>
          ) : null}
          <span className="flex-1" />
          {folderActions ? (
            <span className="flex shrink-0 items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              {folderActions(node.files)}
            </span>
          ) : null}
        </li>,
        ...(open ? render(node.children, depth + 1) : []),
      ];
    });

  return <>{render(tree, 0)}</>;
}

/** Switches every file list between full paths and the folder tree. */
export function FileViewToggle() {
  const { t } = useTranslation();
  const view = useSettings((state) => state.fileListView);
  const update = useSettings((state) => state.update);
  const option = (value: FileListView, icon: ReactNode) => (
    <button
      type="button"
      role="radio"
      aria-checked={view === value}
      title={t(`files.view.${value}`)}
      aria-label={t(`files.view.${value}`)}
      className={`flex h-5 items-center gap-1 rounded px-1.5 text-[11px] ${
        view === value ? "bg-raised text-fg" : "text-muted hover:text-fg"
      }`}
      onClick={() => {
        update({ fileListView: value });
      }}
    >
      {icon}
      {t(`files.view.${value}`)}
    </button>
  );
  return (
    <div
      role="radiogroup"
      aria-label={t("files.view.label")}
      className="flex items-center gap-0.5 rounded border border-subtle p-0.5"
    >
      {option("path", <List size={12} />)}
      {option("tree", <FolderTree size={12} />)}
    </div>
  );
}
