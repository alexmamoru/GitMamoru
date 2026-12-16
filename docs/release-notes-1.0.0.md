# GitMamoru 1.0.0

The first release of GitMamoru, a desktop Git client for Linux with a real commit graph
and GitLab integration. It runs the `git` installed on the system, so every result is
what Git itself gives.

**Packages:** `GitMamoru_1.0.0_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+, and `GitMamoru_1.0.0_amd64.AppImage` for the same systems without installing. See
[installing, updating and uninstalling](install.md).

## What it does

**History**
- A commit graph with lanes, merges, stashes, worktrees and work in progress; branch,
  tag and remote labels; quick on very long histories (1.3 million commits open in a
  quarter of a second once Git's commit-graph cache exists, which GitMamoru builds in the
  background when it is missing).
- Filters by branch, author, file, type and date; search; file history and blame;
  comparing branches and commits.

**Daily work**
- Staging and unstaging files, hunks and single lines; discarding with confirmation.
- Diffs unified or side by side, with syntax colours and word changes.
- Commits, amend, "Commit & push"; branches, tags, stashes; fetch, pull and push with
  their options; Undo and Redo of the operations made in the application.

**Merging and conflicts**
- Merge, rebase (also interactive: reorder, squash, drop, reword), cherry-pick, revert,
  reset; warnings before a merge would conflict.
- A conflict editor: both sides and the result, linked by bands and scrolling together;
  take a side, single lines, or let your agent propose a resolution; each line of the
  result shows where it comes from.

**GitLab** (GitLab.com and self-managed)
- Accounts with tokens in the system keyring; cloning from your projects.
- Merge requests (list, changes as GitLab shows them, create, approve, merge), issues,
  pipelines and job logs, releases.

**Your own agents**
- Coding agents you installed (Claude Code and others) run in worktrees.
- They can also write commit messages, merge request descriptions, explanations of
  changes and conflict resolutions, following your instructions. GitMamoru itself has
  no AI, no keys of its own and no telemetry.

**Everything else**
- English, Russian and Ukrainian, more by translation files; light and dark themes;
  keyboard shortcuts; an embedded terminal; task tracker links; the browser of your
  choice for links.

## Known limits

- GitMamoru does not update itself yet: install the newer package by hand (Settings >
  About opens the releases page).
- GitHub, Bitbucket and other providers are not integrated yet (Git itself works with
  any server).
- macOS is planned after this release; Flatpak later.
