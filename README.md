# GitMamoru

A desktop Git client for Linux (and macOS, in beta) with a real commit graph, staging,
diff, merge and rebase tools, and GitLab, GitHub and Bitbucket integration. Built with
Tauri 2, Rust, React and TypeScript.

Everything runs through the `git` you have installed, so results are what Git itself
gives.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/graph-light.png">
  <img src="docs/images/graph-dark.png" alt="The main window: branches and merge requests on the left, the commit graph in the middle, the selected commit with its files on the right">
</picture>

- **History:** a real commit graph (lanes, merges, stashes, worktrees), fast on very long
  histories; filters, search, file history and blame, comparisons.
- **Daily work:** staging down to single lines, diffs (unified or side by side, syntax
  colours), commits and amend, branches, tags, stashes, fetch / pull / push, undo.
- **Harder work:** merge, rebase (also interactive), cherry-pick, revert, reset; a
  conflict editor with both sides, the result and their links, line by line.
- **GitLab, GitHub and Bitbucket** (GitLab.com and self-managed, github.com and GitHub
  Enterprise Server, Bitbucket Cloud): merge and pull requests, issues, CI runs and job
  logs, releases; tokens kept in the system keyring. See [docs/hosting.md](docs/hosting.md).
- **Profiles:** [separate tabs, accounts, commit author and SSH key](docs/profiles.md) for
  work and personal projects.
- **Your agents:** coding agents you installed (Claude Code and others) run in
  worktrees, and can write commit messages, merge requests, explanations and conflict
  resolutions. GitMamoru itself has no AI and no telemetry.
- Interface in English, Russian and Ukrainian; [more languages can be added](docs/translations.md).

**Installing:** Ubuntu 22.04+, Debian 12+, Linux Mint 21+, Fedora 44+ (64-bit),
with `git` 2.34 or newer. See [docs/install.md](docs/install.md) for the DEB and RPM packages, updating and
uninstalling. A [beta for macOS 13+](docs/install.md#macos) is on the releases page, marked
as a pre-release; it was not tried by hand yet.

## Screenshots

The project shown is made up; the application is GitMamoru 1.3.21.

**Stage single lines and commit them**

![Two lines of a file are ticked, staged and committed; the new commit appears in the graph](docs/images/stage-lines.gif)

**Resolve a conflict line by line,** with both sides above and the result below

![One line is taken from the current branch and a block from the merged one; the result shows where each line came from](docs/images/resolve-conflict.gif)

**See who changed each line, and when,** right in the diff

![A diff with a column of dates and authors, coloured per author](docs/images/diff-annotate.png)

**Review merge and pull requests** without leaving the application

![The changed files of a merge request as a tree, with the diff of the selected file](docs/images/merge-request.png)

**Tidy up commits before sharing them**

![The interactive rebase dialog: one commit is reworded and the next one is folded into it](docs/images/interactive-rebase.png)

## Documentation

| File | Content |
| --- | --- |
| [REQUIREMENTS.md](REQUIREMENTS.md) | Product requirements with stable IDs |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layers, modules, data model, schema, risks |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Setup, commands, conventions |
| [ROADMAP.md](ROADMAP.md) | Phases, acceptance criteria, status |
| [CHANGELOG.md](CHANGELOG.md) | Notable changes |
| [docs/install.md](docs/install.md) | Installing, updating and uninstalling |
| [docs/git.md](docs/git.md) | How GitMamoru runs Git; authentication and safety |
| [docs/hosting.md](docs/hosting.md) | GitLab, GitHub and Bitbucket accounts, tokens, what each provider has |
| [docs/profiles.md](docs/profiles.md) | Profiles for work and personal projects |
| [docs/translations.md](docs/translations.md) | Adding interface languages |

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).

File icons: [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
(MIT). Font: Noto Sans (OFL-1.1). Their licences are installed with the package.
