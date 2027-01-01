# Development

## Prerequisites

- Rust (stable, 1.94 or newer) with `clippy` and `rustfmt`: <https://rustup.rs>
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

## Application icon

The source is `assets/icon.svg`. After changing it, regenerate the PNG files used by the
Linux bundles and copy `16x16.png` … `256x256.png` and `icon.png` (512) into
`src-tauri/icons/`:

```sh
pnpm tauri icon assets/icon.svg -o /tmp/gitmamoru-icons
```

## Versioning

Versions followed `0.<phase>.<build>` until the 1.0.0 release (Phase 9); since then
they are `<major>.<minor>.<build>`:

- A phase after 1.0 is a minor version: Phase 11 (GitHub and Bitbucket) is 1.1.x,
  Phase 12 (profiles) 1.2.x.
  `node scripts/version.mjs minor` starts it at `1.<next>.0`.
- The patch number counts the builds handed out during the phase (1.1.0, 1.1.1, …). It
  only grows, so Debian treats every new package as an upgrade. A pre-release suffix such
  as `-dev` is not used: Debian would sort `1.1.0-dev` above `1.1.0`.
- When the owner approves a phase, its last version is tagged on `main` (`v1.1.3`) and
  released as it is. Fixes to a release are further builds of the same minor.
- The version lives in `package.json`, `Cargo.toml` (`[workspace.package]`),
  `src-tauri/tauri.conf.json` and `Cargo.lock`; never edit them by hand:

```sh
pnpm version:show          # current version
pnpm version:bump          # next build: 0.5.0 -> 0.5.1
pnpm version:phase 6       # first build of a phase before 1.0: 0.6.0
pnpm version:minor         # first build of the next minor: 1.1.0
pnpm version:set 0.5.4     # explicit
```

A package for testing is made with: bump, commit, then `pnpm packages`. The build embeds the
short id of the commit (`src-tauri/build.rs`); the status bar shows it next to the
version, e.g. `GitMamoru 0.5.1 (33ce34f)`.

## Release packages

- DEB: `pnpm deb` builds `target/release/bundle/deb/GitMamoru_<version>_amd64.deb`; it
  uses the system's libraries.
- RPM for Fedora: `pnpm rpm` builds `target/release/bundle/rpm/GitMamoru-<version>-1.x86_64.rpm`
  (no rpm tools needed). Its dependencies are names of libraries, not of packages: Fedora 45
  has OpenSSL 3 in `openssl3-libs`. The bundler takes each entry as a bare name, so a version
  (`git >= 2.34`) makes the package impossible to install.
- `pnpm packages` builds both; a release has both.
- `scripts/check-install.sh <package>` installs it in clean containers (Docker): a DEB on
  Ubuntu 22.04 / 24.04, Debian 12 and Linux Mint 21.3 / 22.1, an RPM on Fedora 44 / 45, starts it on a virtual
  display, screenshots it and removes it.
- The update check reads the published GitHub releases (SET-11): the tag must be
  `v<version>` and the packages must keep their names. Attach both
  before publishing the release.
- The install check is not run for every build or release (owner decision, 2026-12-16).
  Before a release, compare with the previous one: the DEB's `Depends`, and the newest
  glibc symbols (`objdump -T`; weak ones do not count). Run the install check only when
  these, the packaging, the Tauri version or the build machine changed, or a supported
  system was added.

## Continuous integration

`.github/workflows/ci.yml` runs on GitHub Actions for every push and pull request, on
Ubuntu 22.04 (the oldest supported platform): `cargo fmt --check`, clippy, `cargo test`,
a check that the generated TypeScript types are committed; clippy and the Rust tests also
on macOS; then `pnpm typecheck`,
`pnpm lint`, `pnpm test` and `pnpm build`. It uses no secrets and publishes nothing.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm tauri dev` | Run the application with hot reload |
| `pnpm tauri build` | Build the release binary, the DEB and the RPM package |
| `pnpm dev` | Frontend only in a browser; backend calls fail and show the error state |
| `pnpm typecheck` | TypeScript, strict |
| `pnpm lint` | ESLint, strict type-aware rules |
| `pnpm test` | Frontend unit tests (Vitest) |
| `cargo test -p gitmamoru-core` | Core tests; also regenerates `src/types/generated/` |
| `cargo clippy --workspace --all-targets -- -D warnings` | Lints |
| `cargo clippy -p gitmamoru-bridge -- -D warnings` | Lints of the program without a window (`crates/bridge`) |
| `cargo fmt --all --check` | Formatting |

The core crate has no Tauri dependency, so its tests and lints run without the system
packages above.

## Testing the interface by hand

Run the application in a nested X display so test input never reaches the desktop, and
with its own `HOME` and data directories so neither your settings nor your global Git
configuration (`~/.gitconfig`) are touched:

```sh
cargo build -p gitmamoru
pnpm dev &                                   # frontend dev server on :1420
Xephyr :99 -screen 1440x900 -no-host-grab &
S=/tmp/gm-sandbox; mkdir -p $S/home $S/data $S/config $S/cache
DISPLAY=:99 GDK_BACKEND=x11 WEBKIT_DISABLE_COMPOSITING_MODE=1 HOME=$S/home \
  XDG_DATA_HOME=$S/data XDG_CONFIG_HOME=$S/config XDG_CACHE_HOME=$S/cache \
  ./target/debug/gitmamoru
```

`DISPLAY=:99 xdotool ...` then drives that instance only. Create test repositories
inside the sandbox; never point a test at a real working copy unless the test only
reads it (cloning from it is fine).

### Stand-in servers

Provider views are checked against stand-in servers on localhost rather than real
accounts (the owner's tokens are never used in tests). Each answers the provider's REST
paths with fixed JSON: a GitLab stand-in is added as a GitLab Self-Managed account
(`http://127.0.0.1:<port>`), a GitHub one as a GitHub Enterprise Server account (it
answers under `/api/v3`). Bitbucket Cloud has a fixed address, so a debug build reads
`GITMAMORU_BITBUCKET_API=http://127.0.0.1:<port>/2.0` to talk to a stand-in instead;
release builds ignore it. In the same way `GITMAMORU_UPDATES_API` replaces the release feed
of the update check (`<api>/releases`, `<api>/releases/tags/v<version>`; packages under
`<api>/dl/`). Add stand-in accounts with "Keep the token for this session
only", so nothing reaches the desktop's keyring, and give a sandbox repository a remote
on the stand-in to see it linked. The automated tests use the same idea
(`crates/core/tests/common/stand_in.rs`).

## Automated tests and Git

Core integration tests (`crates/core/tests/`) run real `git` in temporary directories.
`tests/common/mod.rs` gives every test its own `HOME`, `XDG_CONFIG_HOME`,
`GIT_CONFIG_GLOBAL` and `GIT_CONFIG_NOSYSTEM=1`, so tests neither read nor write the
developer's Git configuration (TEST-1). Use `Sandbox::git()` for the code under test and
`Sandbox::sh()` to build fixtures.

## NVIDIA

With the proprietary NVIDIA driver GitMamoru sets `WEBKIT_DISABLE_DMABUF_RENDERER=1`
at start, because WebKitGTK's DMABUF renderer freezes there. Start with
`GITMAMORU_KEEP_DMABUF=1` to keep the default renderer, e.g. to check whether a newer
driver fixed it.

## Performance of the commit graph

```sh
scripts/make-large-repo.py /tmp/big-repo            # 300 000 commits, about 20 s
GM_PERF_REPO=/tmp/big-repo cargo test --release -p gitmamoru-core \
  --test graph_perf -- --ignored --nocapture
```

The test prints the time to open the graph, to get the first rows and to read the whole
history, and the peak memory of the process. Run `git commit-graph write --reachable`
in the repository to see the difference the commit-graph file makes.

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
  `src/i18n/locales/en.json`, `ru.json` and `uk.json`. A test checks that they have the same keys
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
`$XDG_DATA_HOME/io.github.alexmamoru.GitMamoru/` (usually under `~/.local/share/`). Delete the
file to reset the application; repositories are not affected.

The application identifier is `io.github.alexmamoru.GitMamoru` (REQUIREMENTS Q1). Data saved
under the earlier provisional identifier `org.gitmamoru.GitMamoru` is moved on the first start
(`crates/core/src/identity.rs`).
