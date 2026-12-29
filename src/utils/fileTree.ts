/** Folder tree of changed files, for the tree view of file lists. */
import { splitPath } from "./paths";

export interface FolderNode<T> {
  kind: "folder";
  /** Display name; chains of single folders are joined, e.g. `src/app`. */
  name: string;
  /** Full folder path without a trailing slash. */
  path: string;
  children: TreeNode<T>[];
  /** Every file below this folder, in display order. */
  files: T[];
}

export interface FileNode<T> {
  kind: "file";
  name: string;
  item: T;
}

export type TreeNode<T> = FolderNode<T> | FileNode<T>;

interface Draft<T> {
  folders: Map<string, Draft<T>>;
  files: { name: string; item: T }[];
}

const byName = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function finish<T>(draft: Draft<T>, prefix: string): TreeNode<T>[] {
  const folders = [...draft.folders.entries()]
    .sort(([a], [b]) => byName.compare(a, b))
    .map(([name, child]): FolderNode<T> => {
      let label = name;
      let path = prefix + name;
      let current = child;
      // A folder holding only one folder is shown as one row: `src/app`.
      while (current.files.length === 0 && current.folders.size === 1) {
        const [nextName, next] = [...current.folders.entries()][0] as [
          string,
          Draft<T>,
        ];
        label = `${label}/${nextName}`;
        path = `${path}/${nextName}`;
        current = next;
      }
      const children = finish(current, `${path}/`);
      return {
        kind: "folder",
        name: label,
        path,
        children,
        files: filesOf(children),
      };
    });
  const files = [...draft.files]
    .sort((a, b) => byName.compare(a.name, b.name))
    .map(({ name, item }): FileNode<T> => ({ kind: "file", name, item }));
  return [...folders, ...files];
}

function filesOf<T>(nodes: TreeNode<T>[]): T[] {
  return nodes.flatMap((node) =>
    node.kind === "file" ? [node.item] : node.files,
  );
}

/** Builds the folder tree: folders first, then files, both in natural order. */
export function buildFileTree<T extends { path: string }>(
  items: readonly T[],
): TreeNode<T>[] {
  const root: Draft<T> = { folders: new Map(), files: [] };
  for (const item of items) {
    const [directory, name] = splitPath(item.path);
    const parts = directory.split("/").slice(0, -1);
    let draft = root;
    for (const part of parts) {
      let next = draft.folders.get(part);
      if (!next) {
        next = { folders: new Map(), files: [] };
        draft.folders.set(part, next);
      }
      draft = next;
    }
    draft.files.push({ name, item });
  }
  return finish(root, "");
}

/** Files in the order the tree shows them. */
export function treeOrder<T extends { path: string }>(
  items: readonly T[],
): T[] {
  return filesOf(buildFileTree(items));
}
