# GitMamoru in Orca

A plugin for [Orca](https://github.com/stablyai/orca) that opens the workspace's
repository in GitMamoru, in an editor tab. Experimental.

It needs Orca 1.4.300 or newer and GitMamoru 1.3.24 or newer installed on the same
computer. The tab uses the accounts, settings and profiles of the installed application.

## How it works

- `tab.html` is the interface of the application, built with `src/orca` in place of the
  Tauri API (`vite.orca.config.mjs`).
- `worker.mjs` starts `gitmamoru --bridge` for each open tab: the application without a
  window, which takes commands and sends answers and events as lines of JSON
  (`src-tauri/src/bridge.rs`). It ends with its tab.
- Orca opens custom views only for files, so the plugin writes a small one:
  `.git/gitmamoru/GitMamoru`. In a linked worktree, where `.git` is not a folder, it is
  `<worktree>.gitmamoru`, and `/*.gitmamoru` is added to the repository's `info/exclude`.

## Build and load

```sh
pnpm orca-plugin
orca plugin dev load dist-orca
```

Orca shows what the plugin asks for and the command that approves it. Then open a
workspace and press **GitMamoru** in the status bar, or run **Open GitMamoru** from the
command palette. When the program is not on `PATH`, set it in the plugin's settings.

## Limits

- Orca unloads a tab that is left: the view starts again on return, and a terminal opened
  inside it ends. Use Orca's own terminals.
- Choosing folders and files, saving patches and updating the application work only in its
  window.
- Pasting with the mouse into the built-in terminal and opening files in other programs
  are not available.
- Workspaces on other machines (SSH) are not supported.
