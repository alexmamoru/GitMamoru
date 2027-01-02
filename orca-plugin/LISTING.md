# GitMamoru for Orca

A full Git client in an Orca tab: the commit graph, staging down to single lines, merge,
interactive rebase and conflict resolution, stashes, worktrees, file history, and merge
requests of GitLab, GitHub and Bitbucket.

| System             | What is needed                                                          |
| ------------------ | ----------------------------------------------------------------------- |
| Linux, x86-64      | Git 2.34 or newer, glibc 2.34 or newer (Ubuntu 22.04, Fedora 35)        |
| macOS, other Linux | [GitMamoru](https://github.com/alexmamoru/GitMamoru/releases) installed |
| Windows            | Not supported yet                                                       |

## Use

- Click **GitMamoru** in the status bar, or choose it in the "+" menu of the tabs.
- In a folder with several repositories, tick those to open; the choice is remembered.

## The first start

The Git work is done by a program of GitMamoru. When GitMamoru is installed, its own is used.
Otherwise, on Linux, the tab offers to download one (about 10 MB) from the
[releases of GitMamoru](https://github.com/alexmamoru/GitMamoru/releases). It is downloaded
only after you press the button, and runs only when its SHA-256 checksum is the one in
`program.json`. It is kept in `~/.local/share/gitmamoru-bridge`; delete that folder to remove
it.

Settings are kept in `~/.local/share/io.github.alexmamoru.GitMamoru`, and tokens of connected
accounts in the system's keyring. There is no telemetry: the program talks to your Git
servers and the services you connect.

## Limits

- Workspaces on other machines (SSH) are not supported.
- There are no dialogs of the system in a tab: folders are chosen in a list of its own, and
  patches are saved in the downloads folder.
- Orca opens every file named `Git` or `GitMamoru`, without an extension, in this tab.

## Sources

The files here are built from `source`, the sources of this version without their tests. The
program the plugin downloads is built from the sources of the same release of
[GitMamoru](https://github.com/alexmamoru/GitMamoru). Report problems
[there](https://github.com/alexmamoru/GitMamoru/issues). GPL-3.0-or-later.
