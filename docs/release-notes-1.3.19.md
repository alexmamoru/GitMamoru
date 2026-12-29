# GitMamoru 1.3.19

Icons for the kinds of files, and a folder tree in merge requests.

**Packages:** `GitMamoru_1.3.19_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint 21+,
`GitMamoru-1.3.19-1.x86_64.rpm` for Fedora 44+. See
[installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Added

- File lists show an icon for the kind of each file, by its name or extension, and a plain
  page for unknown kinds. Settings > Appearance > File lists turns them off. The icons are
  from the [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
  (MIT) and are part of the package.
- The changed files of a merge or pull request can be shown as a folder tree, like the
  other lists of changed files. Drag the border between the files and the diff to make the
  list wider or narrower; the width is remembered.

## Fixed

- A Git repository inside the working tree was listed without its name.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
