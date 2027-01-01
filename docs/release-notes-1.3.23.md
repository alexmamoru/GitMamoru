# GitMamoru 1.3.23

A merge request no longer leaves unpushed commits behind.

**Packages:** `GitMamoru_1.3.23_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint 21+,
`GitMamoru-1.3.23-1.x86_64.rpm` for Fedora 44+. See
[installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Fixed

- A branch that was already on the remote but had new local commits was offered a merge or
  pull request without a push, from its older state. The menus now offer to push the branch
  first. The form of a new request warns about commits that are not on the remote and has a
  button to push them.
- A right click on places without a menu of their own, such as the column headers of the
  graph, opened the web view's menu with Back, Forward and Reload. That menu now appears
  only in text fields, on selected text and in the terminal, to copy and paste.

## Security

- The `minimatch` dependency is updated to 11.0.31, which closes a reported vulnerability.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
