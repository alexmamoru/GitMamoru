# Roadmap

Phase definitions and their requirement coverage are in `REQUIREMENTS.md` §24. This file
tracks status and the acceptance criteria of the current phase.

| Phase | Title | Status |
| --- | --- | --- |
| 0 | Architecture and UI design | Done, approved 2026-12-14 |
| 1 | UI shell | Done, approved 2026-12-14 |
| 2 | Real Git foundation | Done, approved 2026-12-14 |
| 3 | Real commit graph | Done, approved 2026-12-14 |
| 4 | Daily Git workflow | Done, approved 2026-12-14 |
| 5 | Advanced Git operations | Done, approved 2026-12-15 |
| 6 | Advanced repository tools | Done, approved 2026-12-15 |
| 7 | GitLab integration | Done, approved 2026-12-16 |
| 8 | Testing and stabilisation | Done, approved 2026-12-16 |
| 9 | Linux production release | Done, released as 1.0.0 on 2026-12-16 |
| 10 | macOS support | In progress (builds 1.3.x) |
| 11 | GitHub and Bitbucket | Done, released as 1.1.2 on 2026-12-16 |
| 12 | Profiles | Done, released as 1.2.0 on 2026-12-17; 1.2.1 on 2026-12-17; 1.2.2 on 2026-12-17; 1.2.7 on 2026-12-17 |

## Phase 10

Deliverable: the application on macOS 13 or later, Apple Silicon and Intel, first as an
unsigned beta. Branch: `phase-10-macos`. Builds are 1.3.x.

Owner decisions (2026-12-17): no Mac at hand, so GitHub Actions builds and tests; a check by
hand on a rented or borrowed Mac before the beta; signing is decided after the beta.

### Acceptance criteria

- [x] Stage 1: builds on macOS and passes every automated test there (420 Rust tests on
      macOS 15, Apple Silicon); Linux stays green.
- [x] Stage 2: no Linux tools needed: opening files and links, browsers, finding Git,
      terminal and agents, askpass, Keychain (MAC-1, MAC-4).
- [x] Stage 3: Cmd shortcuts, application menu, icon, both themes on screenshots (MAC-2, MAC-3).
- [x] Stage 4: a universal `.dmg`, updates with it, installation notes (MAC-5).
- [x] Beta 1.3.2 released without a check by hand, and saying so (owner decision,
      2026-12-17).
- [ ] Stage 5: reports from the beta or a check by hand; then the release (MAC-6 is decided
      after the beta).
- [x] Linux release 1.3.4 with the fixes made since 1.2.7 (owner decision, 2026-12-17).
- [x] Linux release 1.3.5 with highlighting of a branch, GRAPH-15 (owner decision,
      2026-12-17).
- [x] Linux release 1.3.6 with the hand pointer, author tips on graph nodes and the dashed
      line to a far HEAD (owner decision, 2026-12-18).
- [x] Linux release 1.3.7 with copying a folder's path or name (owner decision,
      2026-12-19).
- [x] Linux release 1.3.8 with pictures always shown as images and the SVG preview (owner
      decision, 2026-12-20).
- [x] Linux release 1.3.9 with changed lines of a diff lined up (owner decision,
      2026-12-21).
- [x] Linux release 1.3.10 with a merge commit from the branch menu (2026-12-23).
- [x] Linux release 1.3.11 with jumps between changes of a whole-file diff (2026-12-23).
- [x] Linux release 1.3.12 with the sideways scrollbar of side-by-side diffs (owner decision,
      2026-12-23).
- [x] Linux release 1.3.13 with an always visible sideways scrollbar and outlined jumps
      between changes in diffs (owner decision, 2026-12-25).
- [x] Linux release 1.3.14 with the merge status of GitLab merge requests taken from the
      current check (owner decision, 2026-12-28).
- [x] Linux release 1.3.15 with an interface scale, a bundled font and more contrast in the
      light theme (owner decision, 2026-12-28).
- [x] Linux release 1.3.16 with commit messages that start with `#` kept by squash, reword
      and continue (owner decision, 2026-12-29).
- [x] Linux release 1.3.17 with an RPM package for Fedora 44 and newer, which the application
      also downloads and installs itself (owner decision, 2026-12-29).
- [x] Linux release 1.3.19 with icons for the kinds of files, and the changed files of a merge
      request as a tree in a resizable list (owner decision, 2026-12-29).
- [x] Linux release 1.3.20 with annotations in diffs: the date and author of every line (owner
      decision, 2026-12-30).
- [x] Linux release 1.3.21 with a merge request from the menu of a remote branch (owner
      decision, 2026-12-31).
- [x] Linux release 1.3.23: a merge request from a branch with unpushed commits offers to push
  them first (owner approval 2027-01-01)
- [x] Linux release 1.3.25 with an experimental plugin that shows the application in a tab of
  Orca (owner request, 2027-01-01).
- [x] Linux release 1.3.26: the plugin works without the application installed, and the
      fixes of a review, a security audit and long random tests of everything.
- [x] Linux release 1.3.27: without the Agents view; the plugin in its own repository for
      the catalog of Orca, with thin scrollbars and a tab called "Git".

## Phase 12

Deliverable: profiles that keep tabs, repositories, accounts, the commit author and the SSH
key of work and personal projects apart. Branch: `phase-12-profiles`. Builds are 1.2.x.

Owner decisions (2026-12-17): terminals and agents keep running in a profile that is left;
a repository may be in several profiles; background fetches only for the profile in use.

### Acceptance criteria

- [x] Data of earlier versions moves to the first profile (PROF-1): migration test, and a
      1.1.2 database opened in the sandbox with its tabs, favourites and groups.
- [x] Own tabs, dashboard and groups per profile, also after a restart; 12 quick switches
      in a row with a repository open in both profiles keep every tab (PROF-2).
- [x] Commits from the form and from the terminal carry the profile's author; the
      repository's own author wins (PROF-3).
- [x] SSH is given the profile's key, checked with `ssh -G` and a recording `ssh` (PROF-4).
- [x] A token connected in one profile answers Git there and is neither shown nor used in
      the other, checked with a stand-in server (PROF-5).
- [x] A shell started before a switch is the same shell after coming back (PROF-6).
- [x] Release approved by the owner (2026-12-17); release notes (`docs/release-notes-1.2.0.md`).

## Phase 11

Deliverable: GitHub (github.com and GitHub Enterprise Server) and Bitbucket Cloud
integrations with the same features as the GitLab one. Branch: `phase-11-providers`.
Builds of this phase are 1.1.x (see DEVELOPMENT.md, "Versioning"); the approved build is
released.

Owner decisions (2026-12-16): GitHub and Bitbucket, before macOS; the same features as
GitLab (accounts, projects and cloning, repository link, pull requests, issues, CI,
releases; Bitbucket has no releases, its tags are the local ones); Bitbucket Cloud only
(no Data Center); GitHub including Enterprise Server; sign-in with a token pasted in the
settings, as for GitLab (no OAuth application to register).

Legend as in Phase 3.

### Acceptance criteria

Stage 1, one model for every provider (no change in behaviour for GitLab):

- [x] Provider-neutral model and commands (PRV-1..4): accounts, projects, pull/merge
      requests, issues, CI runs and jobs, releases and users in one set of types; ids
      and project keys are strings (GitHub `owner/repo`, Bitbucket `workspace/repo`,
      GitLab the project id); `hosting_*` commands dispatch on the account's provider;
      each account reports its capabilities, and the interface hides or disables what a
      provider lacks, with the reason (GL-API-11 for every provider).
- [x] Words follow the provider: merge request `!12` on GitLab, pull request `#12` on
      GitHub and Bitbucket; pipelines on GitLab and Bitbucket, workflow runs on GitHub;
      the provider's mark in the remote list, the settings and "Open on …" links.
- [x] Settings > Integrations lists the integrations of every provider (GitLab,
      GitLab Self-Managed, GitHub, GitHub Enterprise Server, Bitbucket Cloud), each with its
      accounts and "Add account"; a provider is listed once it works (RULE-6). The
      "Planned" list is gone.
- [x] Existing GitLab accounts, links and tokens keep working after the update (no new
      token, no lost links: the secret names are kept; migration 3 only adds a column);
      all GitLab tests pass unchanged in substance. Checked in the sandbox against a
      stand-in GitLab: account, project link, merge request, merge dialog, pipeline,
      releases, issues.

Stage 2, GitHub (github.com and Enterprise Server `https://<host>/api/v3`):

- [x] Accounts: a fine-grained or classic personal access token, checked with `GET
      /user`; "Create a token" opens the token page with the needed scopes (`repo`,
      `workflow`, `read:org`); state, expiry and missing scopes of classic tokens shown
      (GitHub reports neither for fine-grained ones); Git over HTTPS to that host answered
      with the account (`x-access-token` and the login are accepted user names).
- [x] Projects: own, collaborator and organisation repositories (a search reads up to
      1000 of them and filters, as GitHub's search cannot be limited to them);
      organisations; details (branches, tags, collaborators where allowed); clone; a
      local repository linked by its remote (`ssh.github.com` too).
- [x] Pull requests: list and filter (merged, closed, mine, assigned, review requested,
      search), details (the merge base from `compare`, the newest workflow run of the
      head, reviews, push permission), commits, changed files, create (draft too), edit,
      assignees, reviewers (asked and no longer asked), labels, approve (a review with
      "Approve"; GitHub has no taking back), merge (merge commit, squash, rebase; the
      branch deleted after when asked), close and reopen; branch protection shown as the
      reason a merge is blocked.
- [x] Issues: list (pull requests left out) and search (GitHub's issue search),
      details, comments, create, edit, assignees, labels, close and reopen; no
      confidential issues or due dates on GitHub, so those fields are hidden.
- [x] Actions: workflow runs with status and history, jobs (grouped under the
      workflow) and their logs (followed to storage without the token, timestamps
      removed), run the workflows of a branch that declare `workflow_dispatch`, re-run
      failed jobs, cancel a run, re-run a job (GitHub cannot cancel or start a single
      job, so those are not offered).
- [x] Releases: list, details with assets and source archives, create (the tag from a
      branch or commit when it does not exist).
- [x] Rate limits (429, and GitHub's 403 with an exhausted quota) reported with the time
      to wait; pagination by `Link` headers; validation errors with GitHub's reasons.
- [x] Words: pull request `#n`, workflow runs, organisations; tests against a stand-in
      GitHub Enterprise Server (6) and checked in the sandbox against one: account,
      link, pull request, merge dialog with the method, workflow run, job log.

Stage 3, Bitbucket Cloud (`https://api.bitbucket.org/2.0`):

- [x] Accounts: an Atlassian API token with scopes plus the account's e-mail (the API
      signs in with both, Git over HTTPS with `x-bitbucket-api-token-auth` and the
      token); "Create a token" opens the Atlassian token page, the form lists the scopes;
      state shown (Bitbucket reports neither scopes nor expiry of API tokens).
- [x] Projects: the user's workspaces (`/user/workspaces`) and the repositories they are
      a member of in each (Bitbucket's list of every repository a user can reach is
      retired), search by name; details (branches, tags; members only for
      administrators, so none); clone; link by remote.
- [x] Pull requests: list and filter (state, mine, review requested, search), details
      (merge base, the head's build status, approvals), commits, changed files, create
      (draft too, reviewers, close the branch), edit, approve and take back, merge (merge
      commit, squash, fast-forward; close the source branch), decline; no reopening,
      assignees or labels (Bitbucket has none), so they are not offered.
- [x] Issues where the repository has the issue tracker on; otherwise the panel says it
      is off. Bitbucket's states shown as open or closed; one assignee.
- [x] Pipelines: list with status and build numbers, steps and their logs, run for a
      branch, stop; Bitbucket cannot re-run through its API, so that is not offered.
- [x] No Releases panel for Bitbucket.
- [x] Words: pull request `#n`, decline, fast-forward, workspaces; tests against a
      stand-in Bitbucket (4) and checked in the sandbox against one (a debug build reads
      `GITMAMORU_BITBUCKET_API`): account, link, pull request, merge dialog, pipeline,
      the issue tracker off, no releases.

Stage 4, checks and release:

- [x] Tests for each provider against a stand-in server (accounts, 401 / 403 / 404 /
      429, pagination, every action, token never in a URL); redaction masks GitLab
      (`glpat-`), GitHub (`ghp_`, `github_pat_`, …) and Atlassian (`ATATT`) tokens in
      any text.
- [x] Checked in the Xephyr sandbox against stand-in servers. No results from real
      GitHub or Bitbucket accounts are recorded; the release notes say so.
- [x] Documents: README, ARCHITECTURE (provider abstraction), DEVELOPMENT (stand-in
      servers), `docs/hosting.md` (accounts, tokens, what each provider has) and
      CHANGELOG, release notes (`docs/release-notes-1.1.2.md`).
- [x] New versions (added by the owner, SET-11): hourly check, messages under a bell, DEB
      download with its checksum verified, link to the release. Checked in the sandbox
      against a stand-in feed.
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (402), `pnpm
      typecheck`, `pnpm lint`, `pnpm test` (197). The install check on every system was not
      repeated (owner decision): packaging, dependencies and the glibc needed are those of
      1.0.0.
- [x] Release ordered by the product owner (2026-12-16).

### Decisions to confirm

- Versions: builds 1.1.0, 1.1.1, …; the approved build is tagged and released as it is
  (a pre-release suffix would sort above the release in Debian).
- Test accounts: a GitHub token for the playground repository and a Bitbucket account
  with a test workspace, added by the owner in the application; I never read or ask for
  a token.

## Phase 9

Deliverable: a production-ready Linux desktop application, released as 1.0.0.
Branch: `phase-9-linux-release`. Builds of this phase are 0.9.x.

Owner decisions (2026-12-16): Maintainer "Dubyna Mamoru
<alexmamoru@users.noreply.github.com>"; 1.0.0 at the end of the phase; no updater for
now (the version and a link to the releases instead); no Flatpak in this phase; no
AppImage at all (the DEB is the only package).

Legend as in Phase 3.

### Acceptance criteria

- [x] DEB package: depends on `git (>= 1:2.34)` (the minimum the application checks),
      section `vcs`, Maintainer, homepage, long description; icons 16 to 512 in the
      standard hicolor folders; desktop entry (PKG-2, PKG-4).
- [x] Installation checked in clean containers (`scripts/check-install.sh`): Ubuntu
      22.04 (git 2.34) and 24.04, Debian 12, Linux Mint 21.3 and 22.1: installed with its
      dependencies by apt, started on a virtual display (screenshot of the start screen),
      removed cleanly. Moved here from Phase 8.
- [x] AppImage (PKG-1): dropped by the owner; the DEB is the only package.
- [x] Installation, update and uninstallation instructions (`docs/install.md`: DEB with
      apt, updating, uninstalling and removing settings and keyring
      entries); README brought up to date.
- [x] Settings > About: version and commit, the releases page, that updates are
      installed by hand, the licence (SET-11 as decided); the "Planned settings"
      section is gone (updates were its last item).
- [x] Checks before the repository can be public (2026-12-16): licences of all 383
      Rust crates and 68 frontend packages that go into the build are GPL-3.0
      compatible (MIT, Apache-2.0, BSD, ISC, Zlib, Unicode, MPL-2.0, CDLA-Permissive);
      gitleaks found no secrets in the whole history (only test tokens and a
      placeholder); no other product is named in the application or its documents.
      Commits carry the owner's GitHub noreply address.
- [x] Release notes (`docs/release-notes-1.0.0.md`); released as 1.0.0 after the owner's
      approval.
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (363),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (188); the 1.0.0 DEB checked on Ubuntu
      22.04 / 24.04, Debian 12, Linux Mint 21.3 / 22.1.
- [x] Reviewed and approved by the product owner (2026-12-16), as 0.9.2; released as
      1.0.0.

## Phase 8

Deliverable: a stable application with no known critical or high-priority defects.
Branch: `phase-8-stabilization`.

Legend as in Phase 3.

### Acceptance criteria

- [x] Fixture repositories by script (TEST-3): `scripts/make-fixtures.py <folder>` builds
      octopus and criss-cross merges, a 20 000-commit linear history, 60 parallel
      branches, renames (one uncommitted), a merge and a rebase stopped on conflicts, a
      detached HEAD, a shallow clone, a bare repository, worktrees, and unusual paths
      (Cyrillic, emoji, spaces, a leading dash) with a binary file; Git runs with the
      user's configuration hidden.
- [x] Scenario tests (`crates/core/tests/scenarios.rs`): a repository of another owner
      is refused with its own error and `safe.directory` is never bypassed in the source
      (SEC-19); a criss-cross history opens and merges; a missing Git executable is
      reported; an unreachable remote is a network error. Already covered elsewhere:
      octopus, detached HEAD, shallow and bare repositories, renames, partial staging,
      merge / rebase / cherry-pick conflicts and their abort, worktrees, cancellation,
      GitLab 401 / 403 / 404 / 429 and older servers (against a stand-in server).
- [x] Manual pass over the fixtures in the nested display found and fixed: the rebased
      branch was shown as "HEAD"; "Commit & push" was offered during a rebase,
      cherry-pick or revert; Pull was offered in a bare repository; Continue said
      "continued" when the operation had finished. Tails from Phase 7: the operation's
      message stayed in the commit form after it; the conflicted files list had no
      height; conflict "»" / "×" buttons and a strip of conflict marks.
- [x] Performance: the 20 000-commit fixture shows its first rows about 0.8 s after
      opening, in a debug build. PERF-11 on 1.3 million commits
      (`scripts/make-large-repo.py`, `graph_perf`, release): open 0.23 s; first 200
      rows 5.0 s without Git's commit-graph cache, 0.24 s with it; all rows 9 s; 340 MB.
      The cache is now written in the background when a first page is slow and it is
      missing (owner decision 2026-12-16; Settings > Commit graph > Long histories, on
      by default). Status refresh of an 80 000-file working tree (`graph_perf`,
      `GM_PERF_TREE`), warm: median 0.23 s (target under 1 s). Scrolling is virtualised
      (PERF-2, 3). Checked by the owner on 0.8.0 (2026-12-16): the 1.3-million-commit
      repository, the background cache and scrolling are fine.
- [x] Frontend regression tests for the menus that went wrong before: fast-forward,
      merge and rebase oriented as in the reference (a branch behind the checked-out
      one moves), the merge request item (into the clicked branch from the checked-out
      one, push first, open an existing one), merge requests grouped by branch.
- [x] Security review: the CSP loads nothing remote (`default-src 'self'`, images only
      as data URLs, no `unsafe-eval`) and the window has only `core:default` (SEC-17);
      the four places that insert HTML take highlight.js output, whose text is escaped
      (a test feeds hostile content to all of them). No log files; error details are
      redacted, now the agent's output too (SEC-12). Destructive operations ask first
      (discard, delete branch / tag / stash / worktree / remote, hard reset, force push,
      abort); dropping commits does not ask but is undone with Undo, as in the
      reference (SEC-5, SEC-6).
- [x] Linux environment: moved to Phase 9 with the owner's agreement (installing the DEB
      on Linux Mint, Ubuntu and Debian is part of the release).
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (363),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (184).
- [x] Reviewed and approved by the product owner (2026-12-16), as 0.8.1.

## Phase 7

Deliverable: a fully functional GitLab integration. Branch: `phase-7-gitlab`.

Legend as in Phase 3.

### Acceptance criteria

- [x] Instances, secure credential storage, authentication, accounts (GL-ACC-1..8,
      GL-SEC-1..9, SET-9): Settings > GitLab: add an account on GitLab.com or a
      self-hosted instance with a personal access token ("Create a token" opens the
      instance's token page with the `api` scope); the token is checked (`GET /user`),
      kept in the Secret Service (keyring crate, pure Rust D-Bus) or, without one, in
      memory for the session only; the database keeps a secret name only. Each account
      shows its user, instance, state (connected, token refused, token needed,
      unreachable), token name, expiry and scopes, a warning without `api`; new token,
      Git over HTTPS to that server uses the account (prompts answered in the backend);
      remove (secret deleted first). Tokens are a type without Debug / Display /
      Serialize and travel only in the `PRIVATE-TOKEN` header; HTTP with the system
      certificate store (native TLS) for company certificate authorities. Tests:
      store, client against a stand-in server (401 / 403 / 404 / 429, pagination,
      unreachable), session tokens. In the window: account added against a stand-in
      instance, removed, no token in the database.
- [x] Projects (GL-PROJ-1..4, 6, 7): the Clone dialog has a GitLab tab: account,
      "My projects" with search (membership, most recently active first, more pages on
      demand) or "Groups" with subgroups and a path to go back; avatars, namespace,
      visibility; the chosen project's description, visibility, stars, branch and tag
      counts, members with avatars (when GitLab shows them), "Open on GitLab"; HTTPS (with
      the account) or SSH address, folder name and branch list filled in. Avatars come
      from GitLab through the backend (token sent to the instance only) as `data:` URLs.
      Tests against a stand-in server. In the window: list, search, groups, details,
      avatars against a stand-in instance.
- [x] Repository association (GL-PROJ-5): remotes are matched to connected instances by
      their address (HTTPS, `git@host:path`, `ssh://`, instances under a path); the first
      one (origin first) whose project the account can see links the repository. The
      toolbar shows the project (avatar and path, a click opens it on GitLab); remotes on
      GitLab show the project's avatar (linked remote) or the GitLab mark, in the left
      panel and on graph labels. Read again when remotes or accounts change; a GitLab
      failure only leaves the project unknown. Tests. In the window against a stand-in.
- [x] Merge requests: list, details (GL-MR-1, 4, 5): the left panel's "Merge requests"
      section lists the linked project's merge requests (state: open, merged, closed,
      all; whose: everyone's, created by me, assigned to me, review requested; the panel
      search filters by title, number, author, branch; more pages on demand). A click
      shows it in the centre: state, draft, source → target branches, author, pipeline,
      approvals (who, how many still needed), assignees, reviewers, labels, description;
      its commits (a click shows the commit in the graph); its changed files (`/diffs`,
      `/changes` on older servers), with the diff read locally between the merge
      request's base and head once they are in the repository, else a Fetch button.
      Tests against a stand-in server. In the window against a stand-in instance.
- [x] Merge requests: create and manage (GL-MR-2, 3, 6, 7, 8): "New merge request…"
      in the panel, "Push … and start a merge request" / "Start a merge request from …"
      in the commit and branch menus ("Open merge request !n" when one is open). The
      dialog: from and into branches (a branch not on the remote yet offers Push),
      title, draft, description, assignees and reviewers (search among the project's
      people), labels (the project's, with colours), delete the source branch, squash;
      the same dialog edits. In the merge request: Edit, Approve / Revoke approval,
      Merge (dialog with squash and delete options; the head seen is sent so a moved
      branch is refused), Close / Reopen. Actions the user may not take are disabled
      with GitLab's reason shown (permissions, draft, conflicts, pipeline, approvals,
      threads, rebase) (GL-API-11). Tests against a stand-in server (request bodies).
      In the window against a stand-in instance: create, edit, approve, merge, close,
      reopen.
- Code review and discussions (GL-CR-1..5): dropped by the owner on 2026-12-16 (done
  on GitLab).
- [x] Issues (GL-ISS-1..5): the left panel's "Issues" section lists the linked project's
      issues (state: open, closed, all; whose: everyone's, created by me, assigned to me;
      the panel search filters by title, number, author, assignee, label; more pages on
      demand) and "New issue…". A click shows it in the centre: state, author, assignees,
      labels, milestone, due date, confidential, description, comments (GitLab's own
      notes smaller) with a box for a new one; Edit (title, description, assignees,
      labels, due date, confidential) and Close / Reopen. Tests against a stand-in
      server. In the window against a stand-in instance: list, details, comment, close,
      edit.
- [x] CI/CD pipelines and jobs (GL-CI-1..5): the left panel's "Pipelines" section lists
      the pipelines of the checked-out branch (or of all branches), newest first, read
      again when branches move; "Run pipeline for <branch>". A click (also on the
      pipeline status of a merge request) shows it in the centre: status, branch,
      commit, who started it, when, how long; its jobs by stage with Retry, Cancel or
      Run (manual jobs) on hover; Retry or Cancel the pipeline; the chosen job's log,
      cleaned (colours, GitLab's section markers, progress rewrites) and opened at its
      end, only the last 2 MB of a long one. While it runs, the pipeline and the log of a
      running job are read again every 5 seconds. Tests (log cleaning; API against a
      stand-in). In the window against a stand-in instance: list, jobs, log, run,
      cancel.
- [x] Releases (GL-REL-1..3): the left panel's "Releases" section lists the linked
      project's releases, newest first, and "New release…"; a tag's menu has "Create
      release from tag…" (or "Show the release"). A click shows it in the centre: name,
      tag, commit (a click shows it in the graph), author, date, upcoming, notes, assets
      (links and source archives, opened in the browser). The dialog takes an existing
      tag, or a new one made on GitLab from a branch (fetched afterwards), a name and
      notes. Tests against a stand-in server. In the window against a stand-in instance:
      list, details, create.
- [x] API behaviour (GL-API-1..11): REST only (GL-API-1); lists come in pages with
      "Show more", totals when GitLab gives them (GL-API-2); a "retry after" of up to
      10 s is waited out once for reads, a longer one is reported with its time
      (GL-API-3); a refused permission or token scope says so (GL-API-4); features
      missing on older servers fall back or are left out: `/changes` for `/diffs`, no
      approvals, no detailed merge status (GL-API-5); an unreachable server, a refused
      token and "not found" have their own messages, the token one pointing to
      Settings > Integrations (GL-API-6..8); GitLab calls run in the background and local
      Git never waits on them (GL-API-9); all GitLab calls are in the provider module
      (GL-API-10); merge request actions the user may not take are disabled with
      GitLab's reason (GL-API-11). Tests against a stand-in server (429, 401, 404).
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (357),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (169).
- [x] Reviewed and approved by the product owner (2026-12-16), as 0.7.30, after checks
      against a real GitLab.

## Phase 6

Deliverable: a complete local Git management experience. Branch:
`phase-6-advanced-tools`.

Legend as in Phase 3.

### Acceptance criteria

- [~] Writing with the user's agent (AIW-1..6), added by the owner on 2026-12-16: ✦ in
      the commit form, "Write with agent" in the new merge request dialog, "Explain
      changes" in the commit details; Settings > Agent writing with the command, global
      and per-kind instructions and ready-made phrases.
- [~] Agents in worktrees (AGENT-1..6), added by the owner on 2026-12-15 and removed on
      2027-01-02 as of little use in a Git client: a List /
      Agents switch at the top of the left panel; Agents shows a card per worktree
      (main marked, branch, folder, +added / ✎modified, session state); "Start Claude
      Code Session" creates a worktree with a new branch and starts the agent in it, ⚡
      starts it in the current worktree, a card's menu starts any configured agent, stops
      or closes the session, opens the worktree, removes it. Clicking a card shows the
      session's terminal in the centre. Claude Code gets hooks through `--settings` for
      that session only and its card shows Waiting for input / Thinking / Done; other
      agents show Running / Ended. Settings > Agents: list of commands, default first.
      Closing the tab with a running agent asks and ends the sessions. In the window
      (with a stand-in `claude` that writes the states): states followed, stop, new
      worktree with a session, close warning.
- [~] Worktrees (WT-1..6): Worktrees section in the left panel (folder, branch, number of
      changed files, the current one marked); "Add worktree…" with a new branch from HEAD or
      a free existing branch (branches used by a worktree are not offered, Git's refusal
      is explained) and a folder next to the repository by default, opened in a new tab;
      menu: open in a new tab, copy path, forget missing worktrees, remove. Removal never
      forces: Git refuses with uncommitted or untracked files and the reason is shown; the
      tab of a removed worktree closes. In the window: create, open, refused and successful
      removal. Tests on real Git.
- [~] File history (HIST-1..5): "File history" from the file menus (working tree, commit
      details) and from the diff; commits that changed the file, following renames, with
      status, author, date; the selected commit's change of the file (against its first
      parent, under the name it had there); Ctrl/Shift+click a second commit compares the
      two versions, also across renames (Git's rename detection is not needed); open a
      historical version read-only with the default application; show in the graph.
      In the window: history across a rename, comparison of two versions. Tests on real Git.
- [~] Blame (BLAME-1..4): of the working tree file (uncommitted lines marked) or at a
      commit; each run of lines shows commit, author and summary, the gutter stripe is
      brighter for newer lines; a click on a line shows its commit with "Show in the
      graph", "Show the change in this commit" (opens the history there) and "Blame before
      this commit"; renames followed; binary files and files over 4 MiB refused; the view
      is virtualised. In the window: blame across a rename, jump to the change. Tests on
      real Git.
- [~] Comparison (CMP-1..5, BR-5): "Compare with <current branch>" on branches, remote
      branches, tags and commits, "Compare with <upstream>" on a local branch, "Compare
      with working directory" on a commit. The view lists the commits only on each side
      (exact counts), the common ancestor, the files that differ (renames paired) and the
      diff of the chosen file; sides can be swapped; it refreshes when refs or files
      change. In the window: main against topic. Tests on real Git.
- [~] Graph filters (GRAPH-12 rest, GRAPH-14): tags were already in the branch list; new
      "File or folder" (commits that changed it, path from the root) and "Commit type"
      (merges, no merges, or a Conventional Commits type such as `feat:`, with or without
      scope and `!`). Composable with the other filters; typed text is matched literally.
      Tests on real Git.
- [~] Favourites and groups (DASH-2, DASH-3): a star on each dashboard row; sections
      Favourites, then each group, then the other repositories, collapsible; row menu
      (right click or "…"): favourite, move to a group / no group / new group, remove from
      the list; groups can be created, renamed and deleted (repositories stay). Stored in
      the application database. In the window: favourite, new group from the menu. Tests.
- [~] Tabs (TABS-3, 4, 6): every view state (diff, file history, comparison, commit form,
      selections) is kept per repository, so switching tabs loses nothing; Git work is
      locked per repository, so a background task never touches another one; closing a
      tab with a running fetch / pull / push, an operation in progress or unresolved
      conflicts always asks, listing what is unfinished (even with the question turned
      off). In the window: merge with a conflict, close asked with both reasons.
- [~] Embedded terminal (TERM-1..3): toolbar "Terminal" and Ctrl+` show a panel at the
      bottom of the tab with the user's login shell in the repository root
      (pseudo-terminal, xterm.js); one per tab, kept with its scrollback while hidden or
      in a background tab, ended with the tab; resizable (height remembered); Ctrl+Shift+C
      / Ctrl+Shift+V copy and paste; the end of the shell is shown with "Start again". The
      user's environment is kept; the application's askpass variables are removed. Git
      commands typed there refresh the view through the file watcher. In the window:
      git status, git switch (graph followed), hide / show, exit and restart.
- [~] Editing a working tree file (EDIT-1..3): "Edit file" in the file menu, "Edit" in
      the diff of a working file and in file history; CodeMirror with syntax colours, line
      numbers, folding, search (Ctrl+F), Ctrl+S saves. Line endings (LF / CRLF) and a
      UTF-8 byte order mark are kept; a clean editor follows changes on disk, an edited
      one offers "Reload from disk" or "Overwrite with my version" and is never
      overwritten silently; closing with unsaved edits asks, and so does closing the tab.
      Binary, non-UTF-8, over 2 MiB, `.git` and symlinked paths are refused. In the
      window: CRLF file edited and saved, conflicting change on disk. Tests.
- [~] Shortcuts (SET-8) and notifications (SET-10): Settings > Keyboard shortcuts lists
      every command; click, press a combination (Ctrl or Alt, or a function key; Escape
      cancels), a combination used by another command is refused and named; remove,
      back to default, restore all. The palette shows the shortcuts in use. Settings >
      Notifications: success notices on / off, how long notices stay (2 to 30 s, warnings
      half as long again); errors always stay until closed. In the window: Ctrl+R for
      Refresh, Ctrl+P refused. Tests.
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (259),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (136).
- [x] Reviewed and approved by the product owner (2026-12-15), as 0.6.6.

## Phase 5

Deliverable: a client supporting advanced Git workflows. Branch: `phase-5-advanced-git`.

Legend as in Phase 3.

### Acceptance criteria

- [~] Application identifier `io.github.alexmamoru.GitMamoru`; data, settings and
      translations of the provisional identifier are moved on the first start. Tests.
- [~] Settings (SET-5d, SET-5e): auto-fetch interval (default 1 minute, background,
      no password prompts, one failure message until a fetch succeeds) and remember
      tabs. Tests.
- [~] Merge and rebase, conflict resolution (MERGE-1, MERGE-2, MERGE-4, CONF-1..9):
      branch and tag menus merge into or rebase the current branch (Git's own merge
      message); a stop on conflicts shows a bar with Resolve, Continue (only once no
      conflict is left), Skip and Abort (confirmed), also for operations started
      outside the application; a Conflicts list with Resolve, take current / incoming;
      a conflict editor with each block side by side (base when Git wrote it), use
      current / incoming / both, an editable result, previous / next conflict, full
      versions, and a warning before saving text that still has markers; after a file
      is resolved the next one opens. In the window: merge with two conflicts, one
      resolved with "use both", one with the incoming file, then Continue (merge commit
      made, untracked file untouched). Tests on real Git.
- [~] Reword (COMMIT-3, COMMIT-11): "Edit commit message…" in the commit menu; HEAD is
      amended with its message only (staged changes stay out), an older commit is reworded
      by a rebase that stops at it, refused when merges follow it; a warning when the
      commit is already on a remote. Hooks run. Tests on real Git.
- [~] `.orig` clean-up (SET-5f): setting, off by default; after a merge or Continue, untracked
      `*.orig` files are removed with `git clean` (tracked and ignored files untouched).
      Tests.
- [~] Interactive rebase (MERGE-3): "Interactive rebase of <branch> from here…" in the
      commit menu opens the plan, newest on top: drag or Alt+↑/↓ to reorder, pick /
      reword / edit / squash / fixup / drop per commit (keys P R E S F D), Reset, a warning
      when the commits are published. The todo list is written by the application
      (no editor); a reword is an `exec` amend right after its pick; refused when merges
      follow the base or the plan does not match the branch. Undoable. In the window:
      reorder, squash, reword, then undo. Tests on real Git.
- [~] Proactive conflict detection (CONF-10): `git merge-tree` against origin/HEAD (or
      origin/main, origin/master, or a chosen branch) after HEAD or refs change; a bar
      names the conflicting files, target can be changed, off per repository or in
      Settings. In the window: conflicting topic branch. Tests on real Git.
- [~] Cherry-pick, revert, reset (COMMIT-5..9): commit menu, merge commits relative to
      their first parent; reset soft / mixed / hard from a submenu, always confirmed,
      hard in red with the consequences spelled out. In the window: hard reset, tag
      creation. Reword (COMMIT-3) is still open.
- [~] Stash (STASH-1..5): toolbar Stash (all changes, untracked included) and Pop
      (newest); a Stashes section in the left panel (click shows the stash's changes,
      double click applies, menu: apply, pop, delete with confirmation); stash one file
      or a selection with a message. Stashes are addressed by commit id, so the list
      moving does not hit the wrong one; a conflicting pop keeps the stash and says so.
      Tests on real Git.
- [~] Tags (TAG-1..5): create a lightweight or annotated tag from the commit menu
      (optionally pushed right away); tag menu: details (kind, commit, tagger, date,
      message), copy name, push to a remote, delete with confirmation, delete on a
      remote with confirmation; checkout is detached and says so. Tests on real Git.
- [~] Patches (COMMIT-13): "Create patch from commit…" saves `git format-patch` output
      where the user chooses; "Create patch from file changes" in the file menu (one file
      or a selection, staged or unstaged, untracked files as new files) saves a patch that
      `git apply` takes. Tests on real Git.
- [~] Undo / Redo (UNDO-1..4): toolbar Undo and Redo with the step in the tooltip,
      Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y outside text fields. Each operation records HEAD and
      the local branches before and after it; undo and redo compare the repository with
      the recorded state and refuse when it moved, and never overwrite local changes
      (commit and soft reset move only the branch, mixed reset the index, the rest uses
      `reset --keep` or a checkout). Push and pull stop the history. A discard keeps the
      file contents as Git objects and is undone from them (refused when the files changed
      since); undoing a commit puts its message back in the form. In the window: discard
      undone, commit undone with its message back; checkout undone and redone, commit
      undone (changes staged) and redone. Tests on real Git.
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (237),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (129).
- [x] Reviewed and approved by the product owner (2026-12-15), as 0.5.20.

## Phase 4

Deliverable: a functional daily Git client. Branch: `phase-4-daily-workflow`.

Legend as in Phase 3. "In the window" means the debug build on a nested X display with
sandbox data; repositories of the owner were not modified.

### Acceptance criteria

- [x] File status (STAGE-1): modified, added, deleted, renamed, type-changed, untracked
      and conflicted files, staged and unstaged apart. Tests and in the window.
- [x] Stage and unstage files, stage all, unstage all (STAGE-2, 3), also before the first
      commit. Tests and in the window.
- [x] Discard (STAGE-4) after a confirmation listing the files; untracked files are
      deleted with `git clean`, conflicted files are refused. Tests and in the window.
- [x] Partial staging (STAGE-6..9): hunks and single lines, staged and unstaged. The
      patch is rebuilt from a fresh `git diff`, checked against the diff the user saw and
      by `git apply --cached --check`, then applied to the index only; working files are
      never written. Edge cases (STAGE-10): no final newline, CRLF, Latin-1, deleted,
      new, binary and renamed files. Tests; in the window the index content was checked
      with Git after staging one line.
- [x] Diff viewer (DIFF-1..11): unified and side-by-side, syntax highlighting
      (highlight.js, selected languages), word diff, F7 / Shift+F7 between changes, full
      file context on demand, binary detection, image diff (old/new), renames, staged
      and unstaged apart, 8 MB / 60 000 line limit with "show anyway", virtualised rows.
      Tests and in the window.
- [x] Commit and amend (COMMIT-1, 2, 10, 12): message from stdin, Ctrl+Enter, amend
      prefilled with the last message, hooks run as Git runs them and their output is
      shown; missing identity is explained. Tests and in the window.
- [~] Commit signing (COMMIT-4) follows the user's Git configuration (`commit.gpgsign`)
      because GitMamoru runs `git commit`. Not tested with a real key.
- [x] Branches (BR-1..3, 6..8): create (from HEAD, a commit or a ref), checkout (double
      click), checkout of a remote branch as a tracking branch, detached checkout of a
      tag, rename, delete (unmerged ones only after a second confirmation), set and
      unset upstream, ahead/behind. Checkout never overwrites local changes; Git's
      refusal is explained. Tests and in the window.
- [x] Fetch, pull and push (BR-4, REMOTE-2): tasks with progress and cancel. Pull modes
      fast-forward-if-possible (merge), fast-forward only and rebase, chosen in the
      settings or from the Pull menu; fetch of all remotes or one, with prune. Push to
      the upstream; without one, a dialog chooses remote and name and sets the upstream.
      Tests against `file://` remotes; in the window: rejected push → pull (merge
      commit) → push; new branch pushed with upstream.
- [x] Rejected push (BR-7, BR-8): explained, with Pull or Force push offered; force uses
      `--force-with-lease`, which a test shows refusing remote work not yet fetched.
- [x] Remotes (REMOTE-1): add (fetched at once), edit URL and push URL, rename, remove;
      delete a branch on the remote after confirmation. Tests and in the window.
- [x] Authentication prompts (REMOTE-4, 5, 8): Git and SSH prompts (username, password,
      passphrase, host key) appear in a dialog; secrets are typed hidden and never
      stored. SSH agents and credential helpers keep working as before. In the window
      against a local server requiring a password: username and password reached the
      server, the failure was reported as an authentication error; Cancel in the prompt
      fails the command cleanly. Clone uses the same prompts.
- [x] Settings (SET-5, SET-6): pull mode, fetch prune, default branch name for new
      repositories; diff layout, word diff, syntax, whitespace.
- [~] PERF-3: the working tree list is not virtualised; it shows at most 5 000 entries
      (counts cover all). With 6 000 untracked files it scrolled without lag in the
      window. PERF-4: diff rows are virtualised.
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (182),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (95).
- [x] Reviewed and approved by the product owner (2026-12-14).

### Decisions to confirm

- **Pull default** is "fast-forward if possible, otherwise merge" (Git's `--no-rebase`).
  The arrow next to Pull chooses what the button does (fetch all or one of the three pull
  modes), as in the reference. Confirmed by the owner.
- **Force push** is only offered after Git rejected a push, and always uses
  `--force-with-lease`; there is no plain `--force`. Explained to the owner, no objection.
- **SET-5 "default branch behaviour"** is read as: the pull mode, fetch prune and the
  branch name proposed for new repositories.

### Known limitations

- A pull that stops on conflicts leaves the merge or rebase in progress; resolving
  conflicts in the application comes in Phase 5 (the repository tab shows the state).
- While a password prompt is open the rest of the window waits; Cancel in the prompt
  stops the command. An unanswered prompt gives up after 5 minutes.
- Answers typed in the prompt are not remembered; use an SSH agent or a credential
  helper to avoid typing them again.
- Commit signing with a passphrase relies on the user's gpg-agent / pinentry.

## Phase 3

Deliverable: an accurate, interactive commit graph. Branch: `phase-3-commit-graph`.

Legend: `[x]` done and verified as described, `[~]` written but not verified, `[ ]` open.
"In the window" means the debug build on a nested X display with sandbox data.

### Acceptance criteria

- [x] History with author, committer, dates, message and SHA (GRAPH-1); branches,
      remote branches, tags (annotated ones peeled) and HEAD, including detached HEAD
      (GRAPH-2); merge commits (GRAPH-3). Tests on real repositories; in the window.
- [x] Lane allocation from real parent relationships (GRAPH-7..9): linear history,
      diverged branches, merges, octopus merges, fork points joining several lines,
      many parallel lines, lane reuse. Golden tests in `git::graph` plus real-history
      tests (every commit above its parents, one lane per octopus parent).
- [x] Stable layout (GRAPH-10): the same history gives the same rows; a reload keeps
      the selected commit. Tested.
- [x] Incremental loading (GRAPH-11): one `git log --date-order` stream per graph,
      laid out as it is read and served in pages of 300; End reads to the end.
- [x] Rendering (RENDER-1..5): canvas lines and nodes, virtualised DOM rows, layout
      computed in Rust. Drawing functions tested; in the window in both themes.
- [x] Selection (GRAPH-4): commits by click and keyboard (arrows, Page Up/Down,
      Home, End), branches and tags from the side panel, parents from the details.
      In the window.
- [x] Uncommitted changes as a row above HEAD (REF-4), with counts. In the window.
- [x] Commit details panel (REF-5): message, author, committer, parents, changed files
      against the first parent (renames shown). Tests and in the window.
- [x] Side panel (REF-2): local branches with ahead/behind, remote branches per remote,
      tags, filter field. In the window.
- [x] Filters (GRAPH-12 partly, GRAPH-13): branch limits the graph; author, message
      text and date range mark matching commits, composable; F3 / Shift+F3 move between
      matches; "only matching" lists them without lines. Tests and in the window.
- [x] Graph reloads when a branch, tag or HEAD moves outside the application, or when
      the working tree becomes dirty or clean. Fingerprint test; in the window (a branch
      created in a terminal appeared).
- [x] Context menu with copy actions; Git actions shown disabled with their phase.
- [x] Graph preferences (SET-7): style "full" (default: author pictures generated
      offline, row bands in lane colour, rounded lane changes, dots for merges) or "compact" (the first, denser look); pictures as
      pattern or initials; author/date/SHA columns. Every column except the message
      can be resized by dragging the boundary between columns anywhere along its height
      (double-click: default width; the graph column's default is automatic); widths
      follow the zoom. In the window.
- [x] Zoom of the graph area (GRAPH-5): Ctrl+= / Ctrl+− / Ctrl+0, also on the numeric
      keypad, and in the settings; saved. In the window.
- [x] Scrolling: the webview keeps at most 40 pages of rows and adds a page without
      copying the others; scroll events render once per frame; rows re-render only when
      their data changes. On the owner's repositories (one with 7 600
      commits and 39 lanes, one with 408 refs) in the nested display, the window
      settles about 0.3 s after 1 500 fast wheel steps.
- [x] Freezes reported by the owner while scrolling could not be reproduced with
      software rendering, with the old or the new code. The machine has an NVIDIA
      GTX 1650 with the proprietary driver, where WebKitGTK's DMABUF renderer is known to
      freeze; GitMamoru now turns that renderer off when it detects the NVIDIA driver
      (`GITMAMORU_KEEP_DMABUF=1` keeps it). Confirmed by the owner on 2026-12-14: the
      freezes are gone.
- [x] Performance (PERF-2, PERF-9) on a generated repository of 300 000 commits
      (`scripts/make-large-repo.py`): first rows in about 0.13 s with a commit-graph
      file, 1.2 s without; all rows read in about 2 s; 79 MB in the application process.
      In the window: first rows in about 0.4 s, wheel scrolling and End without delay.
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (134),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (79), `pnpm build`.
- [~] Not checked on a real repository of Linux-kernel size; the generated one has 8
      branches, so wide graphs (hundreds of parallel lines) are covered by unit tests only.
- [x] Reviewed and approved by the product owner (2026-12-14), including GRAPH-12a.

### Decisions to confirm

- **Filters mark instead of hide.** Git does not rewrite parents for `--author` or
  `--grep`, so hiding non-matching commits breaks the lines of the graph. Matching
  commits are therefore highlighted and the others dimmed, with next/previous navigation
  and an "only matching" list. The branch filter does hide other history.
- **Tag, file path and commit-type filters** stay in Phase 6 as planned.

### Known limitations

- Without a commit-graph file (`git commit-graph write`, also written by `git gc` and
  `git maintenance`), Git must walk the whole history before the first rows appear:
  about 1.2 s for 300 000 commits. GitMamoru does not write the file itself, because that
  would modify the repository.
- Graphs wider than the graph column are cut at its right edge: commits of hidden
  lanes are drawn against the edge and a shadow marks it; drag the column wider.
- The branch filter takes one branch at a time.
- Author pictures are generated patterns or initials, not Gravatar (no network).
  Since Phase 7, repositories linked to a connected GitLab account show the pictures
  GitLab gives for the authors' e-mails (the instance's own default may be Gravatar).
- Diffs of the files listed in the details come with the diff viewer in Phase 4.

## Phase 2

Deliverable: an application that opens and inspects real Git repositories.
Branch: `phase-2-git-foundation`.

Legend: `[x]` done and verified as described, `[~]` written but not verified, `[ ]` open.
"In the window" means the debug build on a nested X display (Xephyr), with its own
`HOME` and data directories, on sandbox repositories built for the test.

### Acceptance criteria

- [x] Git runner (EXEC-1..13): argument vectors, controlled environment, separate
      stdout/stderr, exit codes, progress, cancellation of the whole process group,
      no terminal prompts. Verified by tests (including that a cancelled command and its
      child process stop within seconds, and that the environment is the expected one).
- [x] Git detection and version check (minimum 2.34); a configured executable can be
      chosen and is validated before use; a missing Git shows a banner and disables Git
      actions. Verified by tests and in the window (missing Git, wrong path).
- [x] Open repository (REPO-1, REPO-4): folder picker; opening a subfolder opens the
      repository root; choosing the `.git` folder opens its repository; deeper paths in
      `.git`, plain folders, missing paths and files are refused with a clear message.
      Verified by tests and in the window.
- [x] Detection (REPO-5..9): bare, detached HEAD, unborn branch, shallow clone, linked
      worktree, submodules, LFS. Verified by tests on real repositories; bare and
      upstream display also in the window.
- [x] Operation in progress (CONF-9, detection): merge, rebase with step, `am`,
      cherry-pick, revert, bisect. Merge and rebase verified by tests; the merge banner
      and the conflict list in the window.
- [x] Working tree status: staged, unstaged, untracked, renamed, conflicted; paths with
      spaces, newlines and non-ASCII; 5 000-entry cap with complete counts. Parser and
      real-repository tests; display in the window.
- [x] Clone (REPO-2): dialog with URL, folder, name derived from the URL, branch;
      validation before start; progress in the status bar; cancel removes the partial
      folder; the clone opens in a tab when done. Verified by tests and in the window
      (local clone, and cancel during a 1.6 GB clone).
- [x] Initialise (REPO-3): refuses existing repositories and bad branch names; keeps
      existing files. Verified by tests.
- [x] Remotes listed with credentials masked (REMOTE-1 list). Verified by tests and in
      the window (`https://deploy:***@…`).
- [x] Configuration (REPO-11..13, partly): effective configuration with scope and
      origin, secrets masked, read-only; author identity editable per repository and
      globally (SET-4). Verified by tests (global writes go to the sandbox file) and in
      the window.
- [x] Dashboard (DASH-1, DASH-4..7): repositories from the database, most recent first,
      with branch, change count, operation and last commit; search; remove from list.
      Verified in the window.
- [x] Tabs restored after a restart; a session is never overwritten while Git is
      unavailable. Store tests, `persistTabs` tests, and a restart in the window.
- [x] Background infrastructure (SEC-9, SEC-10): task manager with progress and
      cancellation, per-repository read/write locks. Verified by tests.
- [x] File watcher (DEC-5): refresh after changes outside the application, ignored
      directories skipped, new directories picked up. Verified by tests and in the window
      (`git add` in a terminal updated the panel).
- [x] Settings (SET-2..4): Git executable, global identity, default repository folder.
      Verified in the window.
- [x] Development fixtures removed.
- [x] Standing checks: `cargo fmt`, `cargo clippy -D warnings`, `cargo test` (95),
      `pnpm typecheck`, `pnpm lint`, `pnpm test` (66), `pnpm build`.
- [~] Not exercised in the window: `git init` through the dialog (covered by tests),
      the default-folder setting with Browse, clone over HTTPS/SSH from a real server
      (authentication and network errors are covered by classification tests only).
- [x] Reviewed and approved by the product owner (2026-12-14).

### Known limitations

- Authentication prompts are not shown yet. A clone that needs a password and has no
  credential helper or SSH agent fails with "Authentication failed" (prompts: Phase 4,
  REMOTE-8).
- Configuration editing is limited to the author identity; other keys are read-only.
  Adding and editing remotes is Phase 4.
- File paths that are not valid UTF-8 are displayed with replacement characters.
  Repository roots must be valid UTF-8.
- LFS detection looks at the top-level `.gitattributes` and `lfs/` in the Git
  directory; `.gitattributes` files in subfolders are not read.
- Opening a repository runs `git status`, which honours repository settings such as
  `core.fsmonitor` that execute programs. Git's own `safe.directory` check protects
  against repositories owned by other users and is not bypassed (SEC-19).
- The dashboard reads the status of every listed repository when it is shown, four at
  a time; with very many repositories this takes a while (each row fills in on its own).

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
