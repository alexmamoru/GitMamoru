# GitMamoru 1.3.5

See where a branch comes from and where it went.

**Package:** `GitMamoru_1.3.5_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## New

- **Highlight branch**, in the menu of a commit or a branch label (right click). The
  branch's commits and lines stand out and the rest of the graph fades. Badges mark the
  commit it was created from and every merge into another branch. A bar over the graph
  lists those branches; a click goes to the commit. Escape takes the highlight off.

Git does not record which branch another one was created from. GitMamoru shows the first
commit the branch shares with a main branch, such as `main`, `prod` or `develop`.

## Changed

- Commits left out by a filter are dull instead of see-through: the lines of the graph no
  longer show through the pictures of their authors.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
