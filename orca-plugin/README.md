# GitMamoru in Orca

A plugin for [Orca](https://github.com/stablyai/orca) that opens the workspace's
repository in GitMamoru, in an editor tab. Experimental.

- Open it with **GitMamoru** in the status bar, its icon in the "+" menu of the tabs, or
  **Open GitMamoru** in the command palette.
- A workspace that is a folder of repositories first shows a list of them. Those with
  uncommitted changes or work in the last week are ticked; the chosen ones open as tabs, and
  again the next time. The button beside the "+" of GitMamoru's own tabs shows the list again.
- Orca's sidebars close while the tab is in front and return as they were when it is left.
  They can be opened meanwhile; a setting of the plugin turns this off.

It needs Orca 1.4.300 or newer and GitMamoru 1.3.25 or newer installed on the same
computer. The tab uses the accounts, settings and profiles of the installed application.

## How it works

- `tab.html` is the interface of the application, built with `src/orca` in place of the
  Tauri API (`vite.orca.config.mjs`).
- `worker.mjs` starts a program for each open tab: the application without a window, which
  takes commands and sends answers and events as lines of JSON (`src-tauri/src/bridge.rs`).
  It ends with its tab.
- That program is, in this order: the one set in the plugin's settings; the installed
  application (`gitmamoru --bridge`); the one downloaded by the plugin. An installed
  application comes first, and one too old is not replaced by a download, because both use
  the same database and an older program cannot read that of a newer one.
- The downloaded one is `crates/bridge`: the same commands without the window, WebKit and a
  dependency on the system's OpenSSL. `program.json` names its address, size and checksum;
  `program.mjs` downloads it after a click into `~/.local/share/gitmamoru-bridge`. There is
  one for Linux on x86-64 so far; elsewhere the application has to be installed.
- Orca opens custom views only for files, so the plugin writes a small one:
  `.git/gitmamoru/GitMamoru`. In a linked worktree, where `.git` is not a folder, it is
  `<worktree>.gitmamoru`, and `/*.gitmamoru` is added to the repository's `info/exclude`.
  For a folder of repositories it lies in the `.git` of the first one. The "+" menu makes an
  empty `untitled.gitmamoru` in the workspace, which Orca deletes with its tab.
- Repositories are looked for three levels deep, not in hidden folders, `node_modules`,
  `vendor` and build output (`folder.mjs`). The choice is kept in the application's settings.
- Orca can only toggle its sidebars and does not say whether they are open. The tab finds
  out by how its width changes (`src/orca/panels.ts`), and the worker puts them back about a
  second after the tab has gone silent (`side-panels.mjs`).

## Build and load

```sh
pnpm orca-plugin
orca plugin dev load dist-orca
```

`scripts/build-bridge.sh` builds the program to download and updates `program.json`.

Orca shows what the plugin asks for and the command that approves it. When the program is
not on `PATH`, set it in the plugin's settings.

## Limits

- Orca unloads a tab that is left: the view starts again on return, and a terminal opened
  inside it ends. Use Orca's own terminals.
- Choosing folders and files, saving patches and updating the application work only in its
  window.
- Pasting with the mouse into the built-in terminal and opening files in other programs
  are not available.
- Workspaces on other machines (SSH) are not supported.

## Release

1. Release the application with `gitmamoru-bridge_<version>_linux-x64.gz` from
   `scripts/build-bridge.sh` among its files, and commit `program.json`.
2. Raise the version in `orca-plugin.json`: a published one cannot be changed.
3. `scripts/orca-repository.sh <folder>` puts the built plugin and its sources into a clone of
   the repository Orca's catalog reads; commit there and tag `v<version>`.
