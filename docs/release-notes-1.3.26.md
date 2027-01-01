# GitMamoru 1.3.26

A release for stability and security: the whole code was reviewed, audited and tested at length
on random repositories, and the problems found are fixed.

**Packages:** `GitMamoru_1.3.26_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint 21+,
`GitMamoru-1.3.26-1.x86_64.rpm` for Fedora 44+. See
[installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).
`gitmamoru-bridge_1.3.26_linux-x64.gz` is for the Orca plugin, which downloads it by itself.

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Fixed

- **Conflicts:** a heading underlined with exactly seven "=" was taken for the line between the
  two sides, and lines could get lost. Files with Windows line ends are recognised now, and
  typing in the result of long files is fast.
- **Changing the message of an older commit** could fail or stop half-way. It no longer touches
  your files or what is staged, and works when merges follow the commit.
- **Nothing is left half done** when Git refuses a stash, a cherry-pick of several commits, the
  checkout of a remote branch or an undo.
- **Force push** after a refused push replaces only the commits you have seen.
- With a full disk a file keeps its old content, and a damaged settings file no longer makes the
  application unusable.
- Clearer messages for pulls, moved tags, branches in other worktrees and empty commits.
  Messages no longer cover an open menu.
- Repositories open and refresh faster, above all with many worktrees or branches.
- Works with the Git of Ubuntu 22.04 in the worktree list and when changing remotes.

## Security

- The agent that writes commit messages no longer follows the settings of the repository, which
  could run any program.
- A crafted address of a remote could make older versions of Git send the token of a connected
  account to another server. Tokens are not sent along with redirects either.
- On Fedora, the update that was checked is the one that gets installed.
- Annotate does not run converters of a repository, and files inside `.git` cannot be changed as
  files of the repository.

## Orca plugin (experimental)

- It works without GitMamoru installed: its tab offers to download the program it needs, about
  10 MB, and checks it before it runs.
- "Open repository" and "Browse…" work: the tab has a folder picker of its own.
- Its tab opens faster and always shows the repository of its own workspace. Patches are saved
  in the downloads folder. It no longer closes and opens Orca's sidebars.

The full list is in the
[changelog](https://github.com/alexmamoru/GitMamoru/blob/main/CHANGELOG.md).

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
