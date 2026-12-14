# Roadmap

Phase definitions and their requirement coverage are in `REQUIREMENTS.md` §24. This file
tracks status and the acceptance criteria of the current phase.

| Phase | Title | Status |
| --- | --- | --- |
| 0 | Architecture and UI design | In progress, awaiting review |
| 1 | UI shell | Not started |
| 2 | Real Git foundation | Not started |
| 3 | Real commit graph | Not started |
| 4 | Daily Git workflow | Not started |
| 5 | Advanced Git operations | Not started |
| 6 | Advanced repository tools | Not started |
| 7 | GitLab integration | Not started |
| 8 | Testing and stabilisation | Not started |
| 9 | Linux production release | Not started |
| 10 | Future provider integrations | Needs an explicit product decision |

## Phase 0

Deliverable: a documented architecture and a running application skeleton.

Legend: `[x]` done and verified as described, `[~]` written but not verified, `[ ]` open.

### Checklist

- [x] Requirements restructured with IDs (`REQUIREMENTS.md`).
- [x] Architecture documented (`ARCHITECTURE.md`): layers, directory structure, frontend
      and backend modules, IPC, error handling, data model, provider abstraction,
      database schema, credential storage, UI layout, dependencies, risks.
- [x] Cargo workspace with `crates/core` (no Tauri dependency) and `src-tauri`.
      Verified: `cargo test -p gitmamoru-core` (10 tests), `cargo clippy -D warnings`,
      `cargo fmt --check`.
- [x] SQLite schema, migration 1, migration runner. Verified by tests: fresh schema,
      reopen keeps data, newer database rejected untouched, failed migration rolls back,
      foreign-key cascades.
- [x] `AppError` / `ErrorCode` with TypeScript types generated from Rust.
- [x] React, TypeScript (strict), Vite, Tailwind CSS, Zustand configured.
      Verified: `pnpm typecheck`, `pnpm test` (8 tests), `pnpm build`.
- [x] Themes: dark and light token sets, semantic colour utilities.
- [x] Localisation layer with English and Russian; key and placeholder parity test.
- [x] `services/ipc.ts` as the only backend bridge, with error normalisation tests.
- [x] Tauri 2 shell: configuration, capabilities, `app_info` command, database opened
      at start. Verified: `cargo clippy --workspace --all-targets -D warnings`,
      `pnpm tauri dev` starts, the database file is created with schema version 1.
- [x] Application frame (layout regions, status bar with backend status, theme and
      language switches). Verified in the running window: the status bar shows the
      version and schema version received over IPC; dark and light themes; English and
      Russian.
- [x] `pnpm tauri build --bundles deb` produces `GitMamoru_0.1.0_amd64.deb` (3.6 MiB)
      with binary, desktop entry and icons. The release binary starts and reaches the
      backend.
- [ ] Install the DEB on a clean system and start it from the menu (needs `sudo`).
- [ ] Review and approval of `ARCHITECTURE.md` by the product owner.

### Defined in the architecture document only, implemented in their phase

Code for these would have no caller in Phase 0, so only the design exists:

- Repository data models (Phase 2).
- `Provider` trait and credential storage (Phase 7).
- Navigation between centre views (Phase 1).

### Carried into later phases

- ESLint configuration and a CI workflow running the standing checks (Phase 1).
- Layering test for the module dependency rules (Phase 2, when `git/` exists).
- Persisting theme and language through the `settings` table (Phase 1).
- Loading user-supplied translation files, I18N-2 (Phase 1).
- A designed application icon; the current one is a generated provisional image.
- Final application identifier (REQUIREMENTS Q1).
- DEB details for Phase 9: package name is `git-mamoru` (derived from the product
  name), and `git` is not yet declared as a dependency. AppImage build not attempted.

### Known limitations

- The application does nothing with repositories yet.
- If the database cannot be opened at start, the application exits with an error on the
  terminal instead of showing a window. A visible error screen comes with Phase 1.
