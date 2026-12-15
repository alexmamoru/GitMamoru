# GitMamoru

A desktop Git client for Linux with a real commit graph, staging, diff, merge and rebase
tools, and GitLab integration. Built with Tauri 2, Rust, React and TypeScript.

**Status: early development (Phase 4 of 10).** GitMamoru opens, clones and creates
repositories, draws the commit graph, and covers the daily workflow: staging (down to
single lines), diffs, commits, branches, fetch, pull and push. Merge, rebase, stash and
conflict resolution come next. See [ROADMAP.md](ROADMAP.md).

- Linux: Ubuntu 22.04+, Debian 12+, Linux Mint 21+. macOS support is planned after the
  Linux release (Phase 10).
- Uses the `git` executable installed on the system (2.34 or newer).
- No built-in AI and no telemetry. Coding agents you installed yourself (Claude Code and
  others) can be started in worktrees.
- Interface in English, Russian and Ukrainian; [more languages can be added](docs/translations.md).

## Documentation

| File | Content |
| --- | --- |
| [REQUIREMENTS.md](REQUIREMENTS.md) | Product requirements with stable IDs |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layers, modules, data model, schema, risks |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Setup, commands, conventions |
| [ROADMAP.md](ROADMAP.md) | Phases, acceptance criteria, status |
| [CHANGELOG.md](CHANGELOG.md) | Notable changes |
| [docs/git.md](docs/git.md) | How GitMamoru runs Git; authentication and safety |
| [docs/translations.md](docs/translations.md) | Adding interface languages |

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
