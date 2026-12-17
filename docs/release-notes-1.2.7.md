# GitMamoru 1.2.7

Search in diffs and files, a fast start with many tabs, and tabs that show what is out of
sight.

**Package:** `GitMamoru_1.2.7_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

## New

- **Search (Ctrl+F)** in every diff, also of commits, comparisons, file history and merge
  requests, and in blame. Matches are marked and counted; Enter, F3 and Shift+F3 step
  through them. If nothing is found among the shown changes, the whole file is offered.
- **Tabs that do not fit** have arrows and a shade at the ends. Settings > Appearance can
  put them on several lines instead.

## Faster

- A repository is read when its tab is first shown, not at the start. With 20 tabs the
  start takes about 50 Git commands instead of 800.
- Background fetches run for the tab in front. Another tab is brought up to date when you
  switch to it.

## Changed

- New versions are looked for every ten minutes instead of every hour, and soon after the
  computer wakes up.

## Fixed

- Background fetches over HTTPS use the connected GitLab, GitHub or Bitbucket account. They
  failed with "Authentication failed" although a fetch by hand worked.
- With many tabs, a scroll bar lay over them and took most clicks.
- The search panel of the editor was light text on white. It is readable in both themes and
  translated, and Ctrl+F opens it wherever the focus is.
- Side by side, unchanged lines on the right had the line numbers of the old file.
- The message about a "long history" no longer appears for a short one that loaded slowly.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
