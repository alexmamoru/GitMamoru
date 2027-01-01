/** Folder name Git would choose for a clone of `url`, e.g. `repo` for `git@host:group/repo.git`. */
export function repoNameFromUrl(url: string): string {
  const trimmed = url.trim().replace(/[/\\]+$/, "");
  const last = trimmed.split(/[/:\\]/).pop() ?? "";
  return last.replace(/\.git$/i, "").replace(/\.bundle$/i, "");
}

/** Joins a directory and a single path segment. */
export function joinPath(directory: string, name: string): string {
  return `${directory.replace(/\/+$/, "")}/${name}`;
}

/** The last part of a path: `app` for `/home/me/app/`. */
export function folderName(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

/** Reason a folder name cannot be used, or null when it can. */
export function folderNameProblem(name: string): "empty" | "invalid" | null {
  if (name.trim() === "") return "empty";
  if (name === "." || name === ".." || name.includes("/") || name.includes("\0")) return "invalid";
  return null;
}

/**
 * Splits `a/b/c.txt` into `["a/b/", "c.txt"]` for display. Git lists an
 * untracked repository inside this one as a folder: `a/b/` is `["a/", "b/"]`.
 */
export function splitPath(path: string): [string, string] {
  const index = path.replace(/\/$/, "").lastIndexOf("/");
  return index === -1 ? ["", path] : [path.slice(0, index + 1), path.slice(index + 1)];
}
