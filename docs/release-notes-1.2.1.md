# GitMamoru 1.2.1

A new list of repositories with actions on several of them at once, and a notice of new
versions that leads to the restart.

**Package:** `GitMamoru_1.2.1_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

## New

**List of repositories**
- Foldable sections: open, favourites, your groups, recent (the last 20) and all.
- Each line shows the owner, the branch, commits ahead and behind, the numbers of
  modified, new and deleted files, and the last commit.
- Choose repositories with checkboxes, or take a whole section, to fetch, pull, open or
  close them, mark them as favourites, or move them to a group or profile. One message at
  the end names what was not done and why. Tabs with unfinished work stay open.
- "Uncommitted changes" turns the counting of files off if the list is slow. Folded
  sections are not read at all.

**New versions**
- A new version is told once by a notice that stays until you close it, with the download,
  the installation and the release page. The message stays under the bell.
- After the installation GitMamoru offers to restart, and asks first if a terminal, an
  agent or a task is running.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
- The offer to restart comes with this version, so it is first seen when updating from it.
  After installing 1.2.1 restart GitMamoru yourself.
