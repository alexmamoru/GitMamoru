# GitMamoru 1.2.2

Files moved outside Git are recognised at once, and handled whole.

**Package:** `GitMamoru_1.2.2_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

## Fixed

- Files moved in an editor, a file manager or by an agent are shown as moved at once.
  Before, they were deleted files in one folder and new ones in the other until they were
  staged. Git's own rename detection and its settings (`status.renames`) are used, and the
  index is not changed.
- Stage, unstage, discard, stash and "create patch" take a moved file whole. Before, only
  the new file was taken, and the deletion of the old one stayed behind.
- The diff of a moved file shows what changed in it, not the whole file as new.
- Discarding a new file that another program announced with `git add -N` deletes it, as any
  new file. Before, it was left on disk empty.

## Good to know

- A moved file is staged as a whole, without choosing lines.
- In very large repositories a refresh takes longer while moved files are not staged yet
  (about a second with 60 000 files).
- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
