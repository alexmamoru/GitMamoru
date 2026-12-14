# Roadmap

Phase definitions and their requirement coverage are in `REQUIREMENTS.md` §24. This file
tracks status and the acceptance criteria of the current phase.

| Phase | Title | Status |
| --- | --- | --- |
| 0 | Architecture and UI design | Done, approved 2026-12-14 |
| 1 | UI shell | Done, approved 2026-12-14 |
| 2 | Real Git foundation | Not started |
| 3 | Real commit graph | Not started |
| 4 | Daily Git workflow | Not started |
| 5 | Advanced Git operations | Not started |
| 6 | Advanced repository tools | Not started |
| 7 | GitLab integration | Not started |
| 8 | Testing and stabilisation | Not started |
| 9 | Linux production release | Not started |
| 10 | Future provider integrations | Needs an explicit product decision |

## Phase 1

Deliverable: a complete navigable UI shell. Branch: `phase-1-ui-shell`.

Legend: `[x]` done and verified as described, `[~]` written but not verified, `[ ]` open.

"Verified in the window" means: the debug build was run in a nested X display with its
own data directories and driven with real pointer and keyboard events, and the result
was read from screenshots.

### Acceptance criteria

- [x] Main window with tab strip, main view and status bar (UI-1..3, UI-7).
      Verified in the window.
- [x] Repository dashboard (DASH-1, DASH-5 layout): empty state, repository list,
      search, open as tab. Open / clone / new are visible, disabled and marked
      "Phase 2". Verified in the window with development fixtures.
- [x] Repository tabs (TABS-1, TABS-2, TABS-5): open, activate, close, one tab per
      repository, independent per-tab UI state. Verified by 8 store tests and in the
      window (different collapsed sections in two tabs survive switching).
- [x] Repository workspace: toolbar, left panel with collapsible sections, centre and
      right areas, each with an empty state naming the phase that fills it (UI-15,
      UI-17, REF-1..3 layout). Verified in the window.
- [x] Resizable panels (UI-9): drag, keyboard, double-click reset, show/hide, widths
      and visibility persisted. Drag, hide by shortcut and persistence across a restart
      verified in the window; clamping verified by tests.
- [x] Settings (SET-1, SET-13): theme and language work and persist; shortcut table;
      list of planned settings with their phases. Verified in the window, including
      after a restart.
- [x] Theme switching, dark and light (UI-8). Verified in the window.
- [x] Command palette (UI-14, SET-12): Ctrl+P, filtering, arrow keys, Enter, Escape.
      Opening, filtering and running a command verified in the window; filtering and
      the command list by tests.
- [x] Keyboard shortcuts (UI-12) matched by physical key, so they work on a Cyrillic
      layout. Verified by tests; Ctrl+P, Ctrl+B and Ctrl+, verified in the window.
- [x] Localisation (I18N-1..5): English and Russian; extra languages from files in the
      configuration directory; invalid files reported; markup in a translation shown
      as text. Verified by tests and in the window with a German test file.
- [x] Settings persistence through the `settings` table with validation of keys and
      values. Verified by tests and by reading the database after UI actions.
- [x] Error handling: failed saves and ignored translation files are shown as
      notifications; a database that cannot be opened shows an error screen instead of
      the application and is left untouched. Error screen verified in the window with
      a database from a "newer version".
- [x] Development fixtures are labelled in the list, on the tab and by a banner in the
      workspace, and are absent from the release bundle (checked by searching `dist/`).
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (18),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (41), `pnpm build`.
- [~] Not exercised by hand: Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Alt+B, Ctrl+Shift+H,
      keyboard resizing of panels, double-click reset, middle-click tab close, Escape
      in the palette. The logic behind the tab shortcuts is covered by store tests.
- [x] Reviewed and approved by the product owner (2026-12-14).

### Known limitations

- In a release build no repository can be opened yet, so tabs and the workspace are
  reachable only in a development build through the fixtures. Phase 2 changes this.
- Favourites and repository groups are not shown (Phase 6). Open tabs are not restored
  after a restart (Phase 2, with real repositories).
- Context menus are not part of this phase; they arrive with the first views that need
  them (Phase 3).
- Tooltips are native `title` tooltips.
- The start-up error screen is always in English, because the language setting lives in
  the database that failed to open.
- Closing a tab never asks for confirmation; there are no operations to protect yet
  (TABS-6 is scheduled for Phase 6).
- No CI pipeline: the hosting of the repository is not decided.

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
- [x] DEB installed and started by the product owner (2026-12-14).
- [x] `ARCHITECTURE.md` reviewed and approved by the product owner (2026-12-14).

### Defined in the architecture document only, implemented in their phase

Code for these would have no caller in Phase 0, so only the design exists:

- Repository data models (Phase 2).
- `Provider` trait and credential storage (Phase 7).
- Navigation between centre views (Phase 1).

### Carried into later phases

- A CI workflow running the standing checks (when hosting is decided).
- Layering test for the module dependency rules (Phase 2, when `git/` exists).
- A designed application icon; the current one is a generated provisional image.
- Final application identifier (REQUIREMENTS Q1).
- DEB details for Phase 9: package name is `git-mamoru` (derived from the product
  name), and `git` is not yet declared as a dependency. AppImage build not attempted.
