# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Project skeleton: Cargo workspace (`crates/core`, `src-tauri`), React + TypeScript +
  Vite + Tailwind CSS frontend, Zustand store.
- Application database with versioned migrations (repositories, groups, open tabs,
  settings).
- `AppError` as the single IPC error type; TypeScript types generated from Rust.
- Application frame with dark and light themes and English / Russian interface.
- Requirements, architecture, development and roadmap documents.
- UI shell: repository tab strip, dashboard, repository workspace with resizable and
  hideable side panels, settings screen, command palette (Ctrl+P), keyboard shortcuts
  that work on any keyboard layout, notifications.
- Theme, language and panel layout are saved and restored.
- Additional interface languages can be added as JSON files (`docs/translations.md`).
- An error screen is shown when the application database cannot be opened.
