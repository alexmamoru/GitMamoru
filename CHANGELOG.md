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
