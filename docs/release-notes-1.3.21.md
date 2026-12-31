# GitMamoru 1.3.21

A merge request from the menu of a remote branch.

**Packages:** `GitMamoru_1.3.21_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint 21+,
`GitMamoru-1.3.21-1.x86_64.rpm` for Fedora 44+. See
[installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Fixed

- The menu of a remote branch in the left panel had no merge request item. On
  `origin/develop` it now offers to start a merge or pull request to `develop` from the
  checked-out branch. When that branch is not on the remote yet, the item pushes it first
  and then opens the new request. The labels in the graph already had this item.
- Without a connected account the item stays disabled, and now names both branches.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
