# GitMamoru

A desktop Git client for Linux with a real commit graph, staging, diff, merge and rebase
tools, and GitLab integration. Built with Tauri 2, Rust, React and TypeScript.

**Status: early development (Phase 1 of 10).** The application shell works (tabs,
panels, settings, command palette); it cannot open repositories yet. See [ROADMAP.md](ROADMAP.md).

- Linux only: Ubuntu 22.04+, Debian 12+, Linux Mint 21+.
- Uses the `git` executable installed on the system.
- No AI features, no telemetry.
- Interface in English and Russian; [more languages can be added](docs/translations.md).

## Documentation

| File | Content |
| --- | --- |
| [REQUIREMENTS.md](REQUIREMENTS.md) | Product requirements with stable IDs |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layers, modules, data model, schema, risks |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Setup, commands, conventions |
| [ROADMAP.md](ROADMAP.md) | Phases, acceptance criteria, status |
| [CHANGELOG.md](CHANGELOG.md) | Notable changes |

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
