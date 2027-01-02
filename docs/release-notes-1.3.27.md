# GitMamoru 1.3.27

A small release that makes the left panel simpler, and brings the Orca plugin to its own repository.

**Packages:** `GitMamoru_1.3.27_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint 21+,
`GitMamoru-1.3.27-1.x86_64.rpm` for Fedora 44+. See
[installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).
`gitmamoru-bridge_1.3.27_linux-x64.gz` is for the Orca plugin, which downloads it by itself.

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Removed

- **The Agents view** of the left panel, with its sessions and Settings > Agents. The list of
  branches is shown at once. Worktrees have their section in that list, and an agent can be
  started in the terminal of a tab.

  Agent writing stays as it was: commit messages, merge requests, explanations of changes and
  conflicts, in Settings > Agent writing.

## Orca plugin (experimental)

- It can be installed from
  [its own repository](https://github.com/alexmamoru/orca-gitmamoru).
- Its tab is called "Git" when it is opened from the status bar.
- Thin scrollbars without arrows, as in the window.
- The file of a tab made with "+" is no longer listed by Git as a new file.

The full list is in the
[changelog](https://github.com/alexmamoru/GitMamoru/blob/main/CHANGELOG.md).

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
