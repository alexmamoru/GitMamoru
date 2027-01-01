# GitMamoru 1.3.25

An experimental plugin shows GitMamoru in a tab of Orca.

**Packages:** `GitMamoru_1.3.25_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint 21+,
`GitMamoru-1.3.25-1.x86_64.rpm` for Fedora 44+. See
[installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Added

- Experimental: a plugin for [Orca](https://github.com/stablyai/orca) 1.4.300 or newer that
  opens the workspace's repository in GitMamoru, in an editor tab. It uses the accounts and
  settings of the installed application.
  - In a folder that holds several repositories it asks which of them to open and remembers
    the choice.
  - It opens from the status bar, the "+" menu of the tabs and the command palette.
  - Orca's sidebars close while the tab is in front and come back when it is left. A setting
    turns this off.

  The plugin is not in the packages and is built from the source code for now; see
  [its instructions](https://github.com/alexmamoru/GitMamoru/blob/main/orca-plugin/README.md).
- `gitmamoru --bridge` runs the application without a window for the plugin.

The application itself works as in 1.3.23.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
