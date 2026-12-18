# GitMamoru 1.3.6

Small fixes in the graph and a hand pointer on what can be clicked.

**Package:** `GitMamoru_1.3.6_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## New

- Rest the pointer on a commit's picture or dot in the graph to see its author and e-mail.

## Changed

- Buttons, menu items, rows of the graph and of file lists, branch labels and other
  clickable elements show the hand pointer.

## Fixed

- When the checked-out commit lay far down the history, the line from uncommitted changes
  to it was solid until you scrolled to that commit. It is dashed at once now.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
