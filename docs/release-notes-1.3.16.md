# GitMamoru 1.3.16

A fix for commit messages that start with `#`.

**Package:** `GitMamoru_1.3.16_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Fixed

- Squashing two commits whose messages start with `#`, for example a task number such as
  `#1234 - fix`, stopped the interactive rebase with "Aborting commit due to empty commit
  message". Git treats lines that start with `#` as comments and drops them; the
  application now gives Git another comment character, so these lines stay in the message.
- The same applies to fixup and reword in an interactive rebase, to rewording an older
  commit, and to Continue after a conflict in a cherry-pick, revert, merge or rebase.
  A rebase started outside the application whose message starts with `#` also continues
  instead of failing.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
