# Development

## Prerequisites

- Rust (stable, 1.92 or newer) with `clippy` and `rustfmt`: <https://rustup.rs>
- Node.js 22 and pnpm 10
- Git 2.34 or newer
- System packages for Tauri 2 (Debian, Ubuntu, Linux Mint):

```sh
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file pkg-config \
  libssl-dev libxdo-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev
```

Then:

```sh
pnpm install
```

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm tauri dev` | Run the application with hot reload |
| `pnpm tauri build` | Build release binaries and packages (DEB, AppImage) |
| `pnpm dev` | Frontend only in a browser; backend calls fail and show the error state |
| `pnpm typecheck` | TypeScript, strict |
| `pnpm lint` | ESLint, strict type-aware rules |
| `pnpm test` | Frontend unit tests (Vitest) |
| `cargo test -p gitmamoru-core` | Core tests; also regenerates `src/types/generated/` |
| `cargo clippy --workspace --all-targets -- -D warnings` | Lints |
| `cargo fmt --all --check` | Formatting |

The core crate has no Tauri dependency, so its tests and lints run without the system
packages above.

## Testing the interface by hand

Run the application in a nested X display so test input never reaches the desktop, and
with its own data directories so the real settings are not touched:

```sh
pnpm dev &                                   # frontend dev server on :1420
Xephyr :99 -screen 1440x900 -no-host-grab &
DISPLAY=:99 GDK_BACKEND=x11 WEBKIT_DISABLE_COMPOSITING_MODE=1 \
  XDG_DATA_HOME=/tmp/gm/data XDG_CONFIG_HOME=/tmp/gm/config XDG_CACHE_HOME=/tmp/gm/cache \
  ./target/debug/gitmamoru
```

`DISPLAY=:99 xdotool ...` then drives that instance only.

Development fixtures (`src/dev/fixtures.ts`) give the shell something to show before
repositories can be opened. They exist only in development builds, are labelled
"Dev fixture" everywhere they appear, and are removed in Phase 2.

## Layout

See `ARCHITECTURE.md` §2. In short: logic lives in `crates/core`, `src-tauri` is a thin
shell of command handlers, and `src/` is the React frontend.

## Conventions

- **Requirements.** Cite IDs from `REQUIREMENTS.md` in commits and tests where they apply.
- **Types across IPC** are defined in Rust with `#[derive(TS)] #[ts(export)]` and
  generated into `src/types/generated/`. Never edit those files by hand; run the core
  tests and commit the result.
- **Backend calls** go through `src/services/ipc.ts` only.
- **Errors.** Core modules define their own error enums and convert to `AppError` in
  `crates/core/src/error.rs`. Add an `ErrorCode` when a new kind of failure needs its own
  behaviour in the UI, and add its message to every bundled locale.
- **Strings.** No user-visible text in components; add keys to
  `src/i18n/locales/en.json` and `ru.json`. A test checks that both have the same keys
  and placeholders. Users can add languages with files; see `docs/translations.md`.
- **Unfinished features** are hidden or shown disabled with a `PhaseBadge` naming the
  phase that delivers them. Remove the badge when the feature lands.
- **Commands.** Add user actions to `src/app/commands.ts` so they appear in the command
  palette and can have a shortcut.
- **Colours.** Use the semantic utilities (`bg-surface`, `text-muted`, `border-subtle`,
  `bg-accent`, ...) defined in `src/styles/index.css`, never raw colour values.
- **Database.** Never edit a released migration; add a new numbered file in
  `crates/core/src/store/migrations/` and list it in `MIGRATIONS`.
- **Tests never touch a real repository** or the developer's Git configuration (TEST-1).
- **Language.** Code comments and documentation are in English.

## Application data

The database is `gitmamoru.db` in the application data directory,
`$XDG_DATA_HOME/org.gitmamoru.GitMamoru/` (usually under `~/.local/share/`). Delete the
file to reset the application; repositories are not affected.

The application identifier `org.gitmamoru.GitMamoru` is provisional (REQUIREMENTS Q1).
Changing it later moves this directory.
