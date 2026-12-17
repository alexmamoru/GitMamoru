# GitMamoru 1.3.4

A menu for folders in the tree of changes, readable errors of commits, and fixes for narrow
windows and the light theme.

**Package:** `GitMamoru_1.3.4_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## New

- **Folders in the tree of changed files** have a menu (right click): stage or unstage,
  discard, ignore, stash, save as a patch, open in the file manager.
- **The repository's information page** has a close button, and Escape goes back to the
  graph. Remotes are added, edited and removed there too.

## Fixed

- The reason why a commit failed, such as the output of a Git hook, was squeezed into one
  cut line. It is shown in full.
- When the agent that writes messages fails, the application says so and why, instead of
  "An internal error".
- In the light theme the commit graph had a black band at its right edge.
- In a narrow window the columns of the graph lay over the panel beside it.
- A folder that Git ignores and that appears while its repository is open, such as
  `node_modules/`, is no longer watched; installing packages caused needless refreshes.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
