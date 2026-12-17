# GitMamoru Architecture

Status: approved 2026-12-14; updated as phases land (last: Phase 3). Requirement IDs refer to `REQUIREMENTS.md`.

## 1. Overview

```text
┌──────────────────────────── WebView (React + TypeScript) ───────────────────────────┐
│  app shell · features/* · stores (Zustand) · services/ipc (the only Tauri caller)   │
└───────────────▲──────────────────────────────────────────────┬──────────────────────┘
        events / channels (progress, streams)        commands (async, typed, Result)
┌───────────────┴──────────────────────────────────────────────▼──────────────────────┐
│  src-tauri: thin shell. Command handlers, window setup, state wiring. No logic.     │
├─────────────────────────────────────────────────────────────────────────────────────┤
│  crates/core (no Tauri dependency, fully testable without a webview)                │
│                                                                                     │
│   git/        Layer A  Local Git Core: runner, parsers, graph layout, operations    │
│   providers/  Layer B  gitlab/ (REST client, DTOs) behind providers/mod.rs (Layer C)│
│   store/      SQLite: app metadata only                                             │
│   security/   Secret Service access, redaction                                      │
│   tasks/      background tasks, per-repository locks, cancellation, progress        │
│   error.rs    AppError: the one error type that crosses IPC                         │
└───────────────┬───────────────────────────────┬──────────────────────┬──────────────┘
           `git` process                 Secret Service (D-Bus)     GitLab REST API
```

Dependency rules, enforced by a test that scans `use` statements:

- `git/` imports nothing from `providers/`, `store/` or `security/` (ARCH-A2).
- `providers/` may use `git/` types (remote URLs) but never spawns `git`.
- Only `git/runner.rs` spawns the `git` executable (EXEC-10).
- Only `src/services/ipc.ts` calls Tauri `invoke` (ARCH-P4).

### Why a separate `core` crate

The brief suggests putting everything under `src-tauri/src`. Moving the logic into a
library crate that does not depend on Tauri means the Git core, the store and the
provider compile and test in seconds, without WebKitGTK, both locally and in CI.
`src-tauri` stays a thin adapter. The module layout inside `core` follows the brief.

## 2. Directory structure

```text
REQUIREMENTS.md  ARCHITECTURE.md  DEVELOPMENT.md  ROADMAP.md  CHANGELOG.md  README.md
Cargo.toml                    workspace: crates/core, src-tauri
package.json  vite.config.ts  tsconfig.json  index.html

crates/core/
  src/
    lib.rs
    error.rs                  AppError, ErrorCode
    app.rs                    AppInfo, paths (XDG)
    git/                      runner, repository, status, branches, commits, graph, diff,
                              staging, merge, rebase, stash, tags, worktrees, history,
                              blame, compare, remotes            (filled in Phases 2–6)
    providers/                mod.rs (Provider trait), gitlab/   (Phase 7)
    store/                    mod.rs, migrations/*.sql
    security/                 secrets.rs, redact.rs              (Phase 7; redact Phase 2)
    tasks/                    manager, repo locks                (Phase 2)
  tests/                      integration tests, fixture repo builders

src-tauri/
  src/main.rs  lib.rs  state.rs
  src/commands/               one file per feature; each handler only converts and calls core
  capabilities/default.json   Tauri permissions (SEC-17)
  tauri.conf.json  icons/

src/
  main.tsx
  app/                        App shell, layout regions, view switching
  components/ui/              reusable primitives (Button, IconButton, Panel, EmptyState…)
  features/<feature>/         components + store slice + ipc calls of one feature
  stores/                     cross-feature stores (settings, tabs, tasks)
  services/ipc.ts             typed command wrappers, error normalisation
  i18n/                       setup, locales/en.json, locales/ru.json, locales/uk.json
  types/generated/            TypeScript generated from Rust (never edited by hand)
  styles/                     theme tokens, Tailwind entry
```

## 3. Frontend modules

| Module | Responsibility |
| --- | --- |
| `app/` | Window frame, layout regions (§8), which view is in the centre |
| `components/ui/` | Presentational primitives; no IPC, no stores |
| `features/repositories` | Dashboard, open/clone/init, tab strip |
| `features/commit-graph` | Graph table, canvas lanes, filters, selection |
| `features/branches` | Left panel refs, branch actions |
| `features/staging`, `commits`, `diff` | Working tree panel, commit form, diff viewer |
| `features/merge`, `rebase`, `stash` | Operation flows and conflict editor |
| `features/worktrees`, `file-history`, `blame`, `branch-comparison` | Phase 6 tools |
| `features/gitlab` | Accounts, projects, MRs, issues, pipelines, releases |
| `stores/` | `settings`, `tabs` (one state object per open repository), `tasks` |
| `services/ipc.ts` | The only bridge to the backend |
| `i18n/` | Translation layer, user-supplied locale loading (I18N-2) |

Commands: `app/commands.ts` is the single list of application commands. The command
palette, the global shortcut handler and the shortcut table in the settings all read
it, so a command is defined once. Shortcuts match the physical key
(`KeyboardEvent.code`), which keeps them working on non-Latin layouts.

Settings: `stores/settingsModel.ts` maps typed settings to the backend key/value table
and decodes stored values defensively (a bad value falls back to its default).
`stores/settings.ts` applies and saves changes; a failed save is reported.

State rules: a store holds what the UI needs to remember; Git data is fetched from the
backend and cached per repository tab, keyed by repository id, so tabs never share state
(TABS-2, TABS-4). Rendering-heavy parts (graph, diff) read from plain data structures
outside React and repaint imperatively (RENDER-4).

No router library: the application has one window and the visible view is a store value.

## 4. Backend modules

| Module | Responsibility |
| --- | --- |
| `git::runner` | Spawns `git` with an argument vector and a controlled environment; separate stdout/stderr; exit code; cancellation; progress parsing (EXEC-1..13) |
| `git::*` | One module per operation family. Each builds arguments, calls the runner, parses machine output into typed models |
| `git::graph` | Lane allocation over a commit stream; pure, no I/O (GRAPH-7..11) |
| `git::watch` | Watches the Git directory and the non-ignored working-tree directories (inotify), debounced (DEC-5) |
| `tasks` | Task registry, per-repository read/write lock, cancellation tokens, progress events |
| `store` | SQLite connection, migrations, typed queries |
| `security` | Secret storage, redaction of secrets from logs and errors |
| `providers` | `Provider` trait and the GitLab implementation |
| `error` | `AppError` |
| `src-tauri/commands` | Thin handlers; map inputs, call core, return `Result<T, AppError>` |

### Frontend/backend communication

- **Commands** for request/response. Every command is `async`, runs off the UI thread
  and returns `Result<T, AppError>`.
- **Channels** for streams with a clear owner: graph pages, long diffs, clone/fetch
  progress, job logs.
- **Events** for broadcasts: `repo-changed` (file watcher), `task-updated`.
- **Types** are defined once in Rust and exported to `src/types/generated/` with
  `ts-rs` when the core tests run. CI fails if the generated files differ from the
  committed ones (ARCH-P10).

### Running Git (implemented in Phase 2)

`git::runner::Git` is the only code that starts `git`:

- Argument vectors only; a user value that could look like an option is rejected or
  placed after `--`.
- Git is started through `setsid` (util-linux) when available. It then has no
  controlling terminal, so SSH can never block waiting for a passphrase typed into the
  terminal that launched the application, and it leads its own process group, so
  cancellation reaches the helpers Git started (remote helpers, `index-pack`).
- Environment: inherited `GIT_DIR`-style variables are removed; `GIT_TERMINAL_PROMPT=0`,
  `LC_ALL=C` (messages are parsed and classified), `GIT_EDITOR=false`; read-only
  commands also get `GIT_OPTIONAL_LOCKS=0`.
- Cancellation sends SIGTERM to the group, which lets Git remove what it created (a
  partial clone), and SIGKILL after 5 seconds.
- stderr is split into progress updates (streamed to the caller) and messages (kept,
  at most 64 KiB, for the error report).
- Failures are classified from the English stderr into `not_a_repository`,
  `unsafe_repository`, `auth_failed`, `network` or `git_failed`. Details are redacted
  (`security::redact`) before they leave the core.

Locking: `tasks::RepoLocks` holds one read/write lock per repository path. Reads share
it; writes (init, clone destination, identity) are exclusive.

Watching: `git::watch` registers inotify watches on the Git directory, `refs/`, and every
working-tree directory that `.gitignore` does not exclude, up to 20 000 directories.
Bursts of events become one `repo-changed` event (300 ms quiet, 2 s at most). When the
limit is reached the UI says that changes may need F5.

### Commit graph (implemented in Phase 3)

- `git::session::GraphSession` runs one `git log --date-order` per graph and reads it
  as a stream (`Git::stream`). Rows are laid out as they are read and kept in a compact
  form (binary object ids, interned names; about 260 bytes per commit), so scrolling
  back never re-reads history. The UI asks for rows by index in pages of 300; the
  backend reads only as far as needed. Dropping the session kills the `git log`.
- `git::graph::LaneLayout` is the lane algorithm (see the module comment): a
  deterministic fold over commits in order, producing per row the commit lane, its
  colour and line segments (`through`, `in`, `out`). Golden tests cover the cases of
  GRAPH-8.
- The UI draws with a canvas covering only the visible rows; text columns are
  virtualised DOM rows on a fixed row height. Lane colours come from a 12-colour palette
  per theme. Two drawing styles (full, compact) and a zoom factor scale rows, lanes,
  fonts and columns. Author pictures are generated locally (identicon or initials).
- The webview keeps at most 40 pages (12 000 rows) and adds pages without copying the
  others; the backend keeps all rows, so scrolling back re-fetches cheaply.
- Filters: the branch filter passes the chosen ref to `git log`; author, message and
  dates run a second `git log --format=%H` once, and rows are marked as matching.
- Reloading: `refs::fingerprint` hashes all refs and HEAD. It is part of every
  repository snapshot; when it differs from the graph's, the graph reloads and keeps the
  selected commit.
- Measured on 300 000 generated commits: first rows 0.13 s (1.2 s without a
  commit-graph file), all rows 2 s, 79 MB in the application process.

### Error handling

```rust
pub struct AppError {
    pub code: ErrorCode,          // stable, machine-readable, drives UI behaviour
    pub message: String,          // English fallback; the UI translates by code
    pub detail: Option<String>,   // e.g. git stderr, already redacted
}
```

Codes in use: `internal`, `invalid_input`, `io`, `database`, `git_not_found`,
`git_unsupported`, `not_found`, `not_a_repository`, `unsafe_repository`,
`inside_git_dir`, `already_exists`, `git_failed`, `cancelled`, `auth_failed`, `network`.
Codes are added when first used, not in advance.

Each core module has its own error enum; conversion to `AppError` happens in one place.
The frontend has one handler that turns an `AppError` into a toast or an inline error
state. A command never reports success before Git or the API has confirmed it (SEC-16).

### Repository data model

Implemented in `git::repository` and `git::status`; the TypeScript types in
`src/types/generated/` are the reference. In short:

- `RepositoryInfo`: canonical `root` (the identity of a repository in the application),
  Git and common directories, bare / shallow / linked-worktree flags, submodules and LFS
  detection, and the `Operation` in progress (merge, rebase with step, `am`,
  cherry-pick, revert, bisect) read from Git's marker files.
- `RepositorySnapshot`: `info`, `head` (`branch` / `detached` / `unborn`), `upstream`
  (ahead, behind, gone), `changes` from `git status --porcelain=v2 -z` (entries capped at
  5 000, counts always complete) and `lastCommit`.
- Planned for Phase 3: `Commit { oid, parents, author, committer, subject, body }` and
  `GraphRow { oid, lane, edges, refs }`.

## 5. Provider abstraction

Phase 11 replaced the GitLab-only layer with one model for GitLab, GitHub and Bitbucket
Cloud (PRV-1..7). `crates/core/src/providers/`:

| Module | Role |
| --- | --- |
| `model.rs` | The shared types the frontend sees: `Project`, `Group`, `MergeRequest` (a pull request on GitHub and Bitbucket), `Issue`, `Note`, `Pipeline` (a workflow run on GitHub), `Job`, `Release`, `User`, the input types (`MrFields`, `IssueFields`, `MergeOptions`, `NewRelease`) and their checks |
| `http.rs` | One `Api` per account: native TLS with the system's certificates, the token in a header (`PRIVATE-TOKEN`, `Bearer` or `Basic`) and only to the API's own origin, errors mapped to `ProviderError`, short "retry after" waits taken for reads, rate limits by `retry-after` or GitHub's `x-ratelimit-*` |
| `hosting.rs` | `Hosting`, an enum with one variant per provider; every operation matches on it and calls the provider's module. A provider without a feature answers `ProviderError::Unsupported` |
| `accounts.rs` | Verify, save, check and remove accounts of any provider; which account answers a Git credential prompt, and with which user name |
| `links.rs` | Which remote of a local repository is on a connected server, and its project path |
| `logs.rs` | CI logs cleaned for reading |
| `gitlab/`, `github/`, `bitbucket/` | Each provider's REST calls, in its own words; nothing else calls a provider's API (GL-API-10) |

The model keeps GitLab's shape, which the 1.0 interface was built on: GitLab's answers
are read straight into it, the other providers map theirs. States and statuses use
GitLab's words (`opened`, `merged`; `success`, `running`, `manual`), and other providers'
states are mapped onto them, so the views have one vocabulary. Ids are strings where a
provider has non-numeric ones: a project is `owner/repo` on GitHub, `workspace/repo` on
Bitbucket and its numeric id on GitLab; Bitbucket's user and pipeline ids are UUIDs.
Numbers people see (`!12`, `#12`) stay numbers.

The Tauri commands are `hosting_*`, each with an account id; the account decides the
provider. API errors carry the provider (`AppError.provider`), so messages name it.

In the interface, `features/hosting/providers.ts` holds each provider's name,
capabilities (what to hide or disable, with the reason: no assignees or labels on
Bitbucket pull requests, no releases on Bitbucket, no subgroups outside GitLab, …),
integrations in the settings and token pages. Words follow the provider through i18next
contexts: `useHostingT(path)` passes `{{provider}}` and the provider as the context, so a
key with a `_github` or `_bitbucket` variant ("pull request", "workflow run") is used for
that provider and the plain key otherwise.

Trade-off: the shared model is GitLab-shaped, and a few fields only mean something on
GitLab (`detailedMergeStatus` values, confidential issues, due dates); the other
providers leave them empty or map onto them. The alternative, a model designed apart
from every provider, would have meant rewriting the 1.0 views without changing what the
user sees.

## 6. Database schema

SQLite file `gitmamoru.db` in the application data directory
(`$XDG_DATA_HOME/<application identifier>/`), WAL mode, foreign keys on.
Migrations are numbered SQL files applied in order and tracked with `PRAGMA user_version`.

```sql
-- migration 1 (Phase 0)
CREATE TABLE repo_groups (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  position  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE repositories (
  id              INTEGER PRIMARY KEY,
  path            TEXT NOT NULL UNIQUE,      -- canonical absolute path
  display_name    TEXT,
  is_favorite     INTEGER NOT NULL DEFAULT 0,
  group_id        INTEGER REFERENCES repo_groups(id) ON DELETE SET NULL,
  added_at        INTEGER NOT NULL,          -- unix seconds
  last_opened_at  INTEGER
);
CREATE TABLE open_tabs (                     -- session restore
  position        INTEGER PRIMARY KEY,
  repository_id   INTEGER NOT NULL UNIQUE REFERENCES repositories(id) ON DELETE CASCADE,
  is_active       INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE settings (                      -- application settings, JSON values
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);
CREATE TABLE repo_settings (                 -- per-repository settings and UI state
  repository_id   INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  key             TEXT NOT NULL,
  value           TEXT NOT NULL,
  PRIMARY KEY (repository_id, key)
);

-- migration N (Phase 7)
CREATE TABLE provider_accounts (
  id            INTEGER PRIMARY KEY,
  provider      TEXT NOT NULL,               -- 'gitlab', 'github', 'bitbucket'
  instance_url  TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  username      TEXT NOT NULL,
  display_name  TEXT,
  avatar_url    TEXT,
  secret_ref    TEXT NOT NULL UNIQUE,        -- key in the Secret Service; never the token
  created_at    INTEGER NOT NULL,
  UNIQUE (provider, instance_url, user_id)
);
-- migration 3 (Phase 11): the name an account's API signs in with, where the token
-- alone is not enough (Bitbucket Cloud: the Atlassian e-mail)
ALTER TABLE provider_accounts ADD COLUMN login TEXT;

CREATE TABLE repo_provider_links (
  repository_id  INTEGER PRIMARY KEY REFERENCES repositories(id) ON DELETE CASCADE,
  account_id     INTEGER NOT NULL REFERENCES provider_accounts(id) ON DELETE CASCADE,
  remote_name    TEXT NOT NULL,
  project_id     TEXT NOT NULL,
  project_path   TEXT NOT NULL
);

-- migration 4 (Phase 12): profiles. Replaces repo_groups and open_tabs, and takes
-- is_favorite, group_id and last_opened_at out of repositories.
CREATE TABLE profiles (
  id, name UNIQUE, color, user_name, user_email,
  ssh_key,                                   -- path of the key file, never the key
  is_active
);
CREATE TABLE profile_groups (id, profile_id, name, position, UNIQUE (profile_id, name));
CREATE TABLE profile_repositories (profile_id, repository_id, is_favorite, group_id, last_opened_at);
CREATE TABLE profile_tabs (profile_id, position, repository_id, is_active);
CREATE TABLE profile_accounts (profile_id, account_id);
```

Repositories and accounts are stored once and linked to profiles; the last link removed
takes the row (and the account's token) with it.

### Profiles at run time (PROF-1..7)

- `git::profile` writes `profiles/profile-<id>.gitconfig` in the data directory: it includes
  the user's global files, then sets `user.*` and `core.sshCommand`. `Git` runs with
  `GIT_CONFIG_GLOBAL` pointing there, so Git itself applies the order repository > profile
  > user. Terminals and agents get the same variables (`ProfileEnv`). A permanent `.lock`
  file beside it makes `git config --global` fail rather than write there.
- `AppState::git()` gives a `Git` bound to the profile in use. A task keeps the one it
  started with, and `GITMAMORU_PROFILE` tells the askpass helper whose accounts may answer.
- `app/profileActions.ts` switches: saves and closes the tabs, parks agent sessions and
  terminal panels (terminals are keyed by profile and go on), drops pending provider
  answers, then restores the other profile's tabs.

Nothing derived from Git (branches, commits, status) is stored (STACK-5). Key bindings
and panel sizes are JSON values in `settings` / `repo_settings`.

Crash safety (SEC-11): each write is a transaction; WAL survives a kill; open tabs are
written when they change, not at exit.

## 7. Credential storage

- Tokens of every provider go to the freedesktop Secret Service (GNOME Keyring, KWallet) through
  the `keyring` crate. Item attributes: service `GitMamoru`, account = `secret_ref`.
- SQLite holds `secret_ref` only (GL-SEC-3).
- The token is read in the backend at request time, put in the request header (GitLab's
  `PRIVATE-TOKEN`, `Authorization: Bearer` for GitHub, `Authorization: Basic` with the
  e-mail for Bitbucket)
  and dropped. It is never serialised to the frontend, not even masked (GL-SEC-8). The
  "add account" form sends the token once, over IPC, to a command that stores it.
- Token type is a wrapper without `Debug`/`Display`/`Serialize`, so it cannot be logged
  by accident. A redaction pass strips URL userinfo and known token patterns from Git
  stderr and API errors before they reach logs or `AppError.detail` (GL-SEC-4, 5).
- No Secret Service: the application reports it and offers a session-only token kept in
  memory. No file fallback (GL-SEC-9).
- Removing an account deletes the secret, then the row (GL-SEC-7).
- Git transport keeps the user's SSH agent and credential helpers. A credential prompt
  of Git over HTTPS for a server with a connected GitLab account is answered by the
  backend with that account's user name and token (GL-SEC-6, owner decision
  2026-12-15); the token never leaves the backend except to that Git process. Prompts go through an askpass helper (REMOTE-8): remote commands
  get `GIT_ASKPASS` / `SSH_ASKPASS` pointing at the application binary plus a socket
  path and token in the environment; started that way, the binary forwards the prompt
  over the Unix socket (mode 0600, token checked) to the running instance, which emits
  `askpass-request` and waits for `askpass_answer` (5 minute timeout). Implemented in
  `git::askpass`.

## 8. UI layout

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ [⌂] repo-a │ repo-b ● │ repo-c │ +                                  ▾   🔔  ⚙    │ tab strip
├──────────────────────────────────────────────────────────────────────────────────┤
│ repo-b ▸ feature/x ▾        Pull▾  Push  Branch  Stash  Pop              🔍  ⌘K  │ toolbar
├───────────────┬───────────────────────────────────────────────┬──────────────────┤
│ filter…       │ BRANCH/TAG │ GRAPH │ MESSAGE        │ DATE │ SHA │ Commit details │
│ ▾ LOCAL     4 │            │  ○    │ // WIP  ✎3 +1  │      │     │  or            │
│   ✓ feature/x │ feature/x  │  ●    │ fix: …         │      │     │ Working tree   │
│     main  2↓  │ main       │  │ ●  │ feat: …        │      │     │  Unstaged (3)  │
│ ▸ REMOTE   17 │            │  ●─╯  │ Merge …        │      │     │  Staged (0)    │
│ ▸ WORKTREES 3 │                                               │  ────────────  │
│ ▸ MERGE REQ 3 │   centre: graph  │  diff / blame / history     │  Commit form   │
│ ▸ ISSUES      │           (one at a time, same area)          │                  │
├───────────────┴───────────────────────────────────────────────┴──────────────────┤
│ ⟳ Fetching origin… 42%  [cancel]                        feature/x ↑1 ↓0   en  ☾  │ status bar
└──────────────────────────────────────────────────────────────────────────────────┘
```

- Three resizable columns; the left one collapses to an icon rail (REF-2).
- The home tab `[⌂]` is the dashboard (DASH-1..7).
- The centre shows one of: graph, file diff, blame, file history, branch comparison,
  conflict editor, GitLab views. Opening a file replaces the graph; closing returns.
- The right panel follows the selection: a commit's details, or the working tree with
  the commit form.
- The status bar shows running tasks with progress and cancel (UI-7).
- Themes are CSS custom properties on `:root[data-theme]`; components use semantic
  tokens (`bg-surface`, `text-muted`, `border-subtle`, `accent`), never raw colours.
  Graph lane colours are a separate token list, chosen for contrast in both themes.

## 9. Dependencies

All MIT / Apache-2.0 / ISC / BSD, compatible with GPL-3.0-or-later (OV-14).

Frontend, now: `react`, `react-dom`, `zustand`, `@tauri-apps/api`, `i18next`,
`react-i18next`, `tailwindcss`, `@tailwindcss/vite`, `vite`, `@vitejs/plugin-react`,
`typescript`, `vitest`, `@tauri-apps/cli`.

Frontend, added in Phase 1: `lucide-react` icons; ESLint with `typescript-eslint`.
TypeScript is pinned to 6.x until `typescript-eslint` supports 7.

Phase 3 needed one context menu, written as a small component (`components/ui/
ContextMenu.tsx`) instead of adding Radix; Radix stays an option if menus multiply.

Frontend, when first needed: `@tanstack/react-virtual` for file lists (Phase 4), a
syntax highlighter (decided in Phase 4).

Backend, now: `tauri`, `tauri-build`, `serde`, `serde_json`, `thiserror`, `rusqlite`
(bundled SQLite), `ts-rs`, `tempfile` (tests).

Backend, added in Phase 2: `notify` (inotify), `ignore` (`.gitignore`-aware directory
walk for the watcher), `nix` (signals for cancellation), `parking_lot` (repository
locks), `tauri-plugin-dialog` (folder picker, called from Rust only; it raised the
minimum Rust version to 1.94). `tokio` was not needed: blocking work runs on Tauri's
blocking thread pool. Runtime tool: `setsid` from util-linux (optional).

Backend, when first needed: `tracing` (logging), `keyring` and `reqwest` with
rustls (Phase 7), `tauri-plugin-updater` (Phase 9).

Not used: `git2`/`gitoxide` (the brief requires the native executable, and two Git
implementations would disagree on edge cases), an ORM, a router, a UI kit.

## 10. Risks and technical decisions

| # | Risk / decision | Position |
| --- | --- | --- |
| 1 | WebKitGTK renders slower than Chromium; graph scrolling at 60 fps is not guaranteed | Canvas for lanes, fixed row height, own virtualisation. Prototype on a 1M-commit repository at the start of Phase 3 before building features on it |
| 2 | Graph layout location | Rust: off the UI thread, golden-testable, streams rows. Cost: lane data crosses IPC, so rows are compact and paged |
| 3 | Incremental layout stability (GRAPH-10, 11) | Layout is a deterministic fold over the commit stream; a page extends state and never revisits earlier rows. Ordering of very large histories relies on the commit-graph file; without it the first load is slower and the UI says so |
| 4 | Line-level staging builds patches by hand | Highest correctness risk in Phase 4. Patch builder is a pure function with a large fixture suite (STAGE-10); result is verified by `git apply --cached --check` before applying |
| 5 | Interactive rebase and commit message editing without a terminal | The application binary doubles as `GIT_SEQUENCE_EDITOR` / `GIT_EDITOR` / askpass helper, selected by argument, talking to the main instance over a Unix socket |
| 6 | Changes made outside the application, `index.lock` contention | File watcher with debounce; background reads use `--no-optional-locks`; writes take the per-repository lock; a busy index is reported as `repo_busy`, never retried blindly |
| 7 | Large IPC payloads (diffs, logs) | Channels with chunking; hard size limits with explicit "load anyway" (DIFF-11) |
| 8 | Secret Service absent or locked; different behaviour inside Flatpak | Session-only fallback; Flatpak is optional and evaluated in Phase 9 |
| 9 | (Dropped 2026-12-16: no AppImage) An AppImage bundles WebKitGTK and is large and distro-sensitive | Build on the oldest supported base (DEC-1); DEB is the primary package |
| 10 | Type drift between Rust and TypeScript | Generated types plus a CI diff check |
| 11 | User-supplied translation files (I18N-5) | Plain JSON string tables, rendered as text only, no HTML interpolation |
| 12 | Repository configuration can execute programs (SEC-19) | Never bypass `safe.directory`; document the residual risk; no automatic operations on a freshly opened repository beyond read-only inspection |
| 13 | WebKitGTK GPU quirks (freezes and blank windows with the NVIDIA driver) | `main.rs` sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` when `/proc/driver/nvidia` exists and the user did not choose; the only `unsafe` in the code base. Checked again in Phase 8 |
| 14 | One core crate rather than one crate per layer | Simpler builds; layer rules enforced by a test. Split later if compile times or boundaries demand it |

## 11. Phase 0 checklist

See `ROADMAP.md`.
