# Requirements: Native Linux Git Desktop Client

This file is the single source of truth for product requirements. It is a restructured
version of the original product brief: every original requirement is kept, each one has
a stable ID, and ambiguities found during analysis are resolved or listed as open
questions.

How to use this file:

- Before a phase: read the phase section (§24) and every requirement group it references.
- During work: cite requirement IDs (for example `GRAPH-4`) in commits, tests and reports.
- After a phase: walk the referenced IDs one by one and check them against the Definition
  of Done (§26). Record phase status in `ROADMAP.md`, not here.
- Change requirements only on an explicit product decision. Log each change in §30.

Legend:

- `[A]` marks an addition or interpretation that was not in the original brief. Items
  marked `[A]` are proposals until the product owner confirms them (see §28, §29).
- "where practical / where supported / where permitted" means the feature may be reduced
  or deferred, but the reduction must be reported as a known limitation, never hidden.

---

## 0. Priority Order

When two requirements conflict, the higher one wins:

1. User data safety (working tree, index, refs, stashes, credentials).
2. Correctness of Git behaviour and of what the UI claims.
3. No fake functionality (§25).
4. Phase scope and phase gates (§24).
5. Performance on large repositories.
6. Visual polish.

---

## 1. Product Overview

A modern, professional desktop Git client for Linux, with the usability and visual quality
of the best commercial clients. It provides a full graphical interface for managing local Git
repositories, performing Git operations, reviewing changes, visualising commit history and
interacting with GitLab. It is a real product for daily professional work.

- OV-1. No built-in AI: no assistant of its own, no AI service called by the application
  itself, no AI keys or accounts in it. Exceptions decided by the owner: external
  coding agents the user installed (Claude Code, other CLI agents) can be started in
  worktrees and followed from the application (AGENT-1..6, 2026-12-15), and the user's
  agent can write commit messages, merge requests and explanations of changes
  (AIW-1..6, 2026-12-16). GitMamoru sends nothing to any AI service; the agent runs as
  the user's own program.
- OV-2. Powerful and intuitive graphical Git interface.
- OV-3. All essential and advanced Git operations.
- OV-4. Reliable with large repositories and complex histories.
- OV-5. Multiple repositories and multiple open repository tabs.
- OV-6. Visual commit graph with accurate branch and merge representation.
- OV-7. GitLab.com and self-hosted GitLab integration.
- OV-8. All local Git functionality works offline.
- OV-9. Optimised specifically for Linux desktop environments.
- OV-10. Clean, maintainable, extensible architecture.
- OV-11. Suitable for production use.
- OV-12. Linux first: Linux Mint, Ubuntu, Debian and compatible distributions. macOS
  support follows in Phase 10, after the Linux release; until then no macOS-specific
  code paths are written. No Windows support.
- OV-13. Do not copy any other product's branding, name, logo or proprietary assets, and
  do not name other products in the application or its documentation. The product has
  its own name, icon, colour palette and visual identity.
- OV-14. Product name: **GitMamoru**. The project is open source under GPL-3.0-or-later.
  Every dependency must have a GPL-compatible licence.
- OV-15. No telemetry, no crash reporting, no analytics. The only network traffic is to
  Git remotes, the servers of connected accounts (avatars included) and the update check
  (GitHub, every ten minutes, can be turned off).

---

## 2. Technology Stack

### 2.1 Fixed choices

- STACK-1. Desktop shell: Tauri 2 with a Rust backend.
- STACK-2. Frontend: React, TypeScript (strict mode), Vite, Tailwind CSS.
- STACK-3. Frontend state: Zustand.
- STACK-4. Local storage: SQLite, for application data only (metadata, preferences,
  repository configuration, recent repositories, favourites, groups and similar).
- STACK-5. SQLite never stores Git repository data. Git is the source of truth; anything
  derived from Git and cached must be invalidated correctly (PERF-6).
- STACK-6. Git access: the native `git` executable, driven from the Rust backend. No
  reimplementation of Git behaviour, no shell.

### 2.2 Git process execution

- EXEC-1. Run Git with structured argument vectors only.
- EXEC-2. Never build a shell command by concatenating user-controlled strings; never
  spawn through a shell.
- EXEC-3. Capture stdout and stderr separately.
- EXEC-4. Handle exit codes correctly; a non-zero exit is an error unless the command
  documents otherwise (for example `git diff --exit-code`).
- EXEC-5. Support cancellation of long-running operations where it is safe.
- EXEC-6. Report progress for long-running tasks.
- EXEC-7. Handle Git configuration, environment variables and credentials securely.
- EXEC-8. Never block the UI thread.
- EXEC-9. Serialise conflicting operations on the same repository.
- EXEC-10. `[A]` One runner module is the only place that spawns `git`. It sets a
  controlled environment: `GIT_TERMINAL_PROMPT=0`, `LC_ALL=C` for parsed output,
  `GIT_OPTIONAL_LOCKS=0` for background reads, and an askpass helper for credential and
  passphrase prompts.
- EXEC-11. `[A]` Parse machine formats only: `-z` / NUL-separated output,
  `status --porcelain=v2`, `for-each-ref --format`, `log --format` with explicit
  separators, `blame --porcelain`. Never parse human-oriented or localised output.
- EXEC-12. `[A]` Put `--` before path arguments and reject ref or path values that start
  with `-`, so user input can never be read as an option.
- EXEC-13. `[A]` Read-only commands may run concurrently; commands that write to the
  index, refs or working tree take a per-repository exclusive lock.

### 2.3 Graph rendering

- RENDER-1. Use SVG or Canvas for the commit graph.
- RENDER-2. Virtualise large histories; render only visible rows where possible.
- RENDER-3. Smooth scrolling and selection.
- RENDER-4. Graph layout is independent of the React component tree (a pure module with
  its own tests).
- RENDER-5. Lane allocation is a proper algorithm based on real parent relationships.

### 2.4 Packaging

- PKG-1. AppImage. Dropped by the owner on 2026-12-16.
- PKG-2. DEB, and RPM for Fedora (added by the owner on 2026-12-29).
- PKG-3. Flatpak (optional).
- PKG-4. Correct integration with Linux desktop environments (desktop entry, icon,
  theme awareness, file dialogs, notifications).

---

## 3. Architecture

Three clearly separated layers.

### 3.1 Layer A: Local Git Core

The foundation. Works with no GitLab account and no network.

- ARCH-A1. Responsibilities: repository discovery and management, repository inspection,
  Git commands and operations, branch and tag management, commit graph generation, diff
  generation, staging and unstaging, merge and rebase, conflict resolution, stash,
  worktrees, file history, blame, branch comparison, generic remote operations.
- ARCH-A2. Never depends on GitLab API availability, and never imports provider code.

### 3.2 Layer B: GitLab Integration

- ARCH-B1. GitLab is the only external provider in the initial product: GitLab.com and
  self-hosted instances.
- ARCH-B2. It is an optional extension of the Local Git Core.
- ARCH-B3. A GitLab API failure never breaks local Git functionality.
- ARCH-B4. Provider-specific logic is separated from generic Git operations.

### 3.3 Layer C: Future Provider Extension

- ARCH-C1. The architecture allows adding providers later (GitHub, Bitbucket, Gitea,
  Forgejo, Azure DevOps).
- ARCH-C2. Do not implement any of them in the initial release and do not spend time on
  them.
- ARCH-C3. Create only the abstractions needed for future providers, without compromising
  the GitLab implementation. The product is GitLab-first.
- ARCH-C4. `[A]` The provider interface is shaped by what GitLab actually needs. Do not
  add methods, capability flags or generic types for hypothetical providers.

### 3.4 Principles

- ARCH-P1. Clear separation of responsibilities; modular, maintainable code.
- ARCH-P2. Strong typing on both sides.
- ARCH-P3. Dependency inversion where appropriate.
- ARCH-P4. Explicit interfaces between frontend and backend.
- ARCH-P5. Centralised error handling.
- ARCH-P6. Secure credential management.
- ARCH-P7. Testable services.
- ARCH-P8. No unnecessary abstraction layers.
- ARCH-P9. No duplicated Git command logic.
- ARCH-P10. `[A]` Frontend/backend types are generated from the Rust definitions (or
  checked against them in CI) so the two sides cannot drift.
- ARCH-P11. `[A]` One error type crosses the IPC boundary, with a stable machine-readable
  code, a user-facing message, and optional Git stderr detail with secrets removed.

### 3.5 Suggested structure

Adapt when necessary; preserve the layer separation.

```text
src/
  app/
  components/
  features/
    repositories/  commit-graph/  branches/  commits/  staging/  diff/
    merge/  rebase/  stash/  worktrees/  file-history/  blame/
    branch-comparison/  gitlab/
  stores/  hooks/  services/  types/  utils/

src-tauri/
  src/
    commands/
    git/
      repository/  branches/  commits/  graph/  diff/  staging/  merge/
      rebase/  stash/  worktrees/  history/  blame/  remotes/
    providers/
      mod.rs
      gitlab/
    database/
    security/
    tasks/
    errors/
```

---

## 4. Interface and User Experience

Professional, modern, clean, information-dense, developer-oriented.

### 4.1 Layout

- UI-1. Main navigation sidebar.
- UI-2. Repository selector and repository tabs.
- UI-3. Main workspace.
- UI-4. Commit graph and commit details.
- UI-5. Changes and file inspection panels.
- UI-6. Contextual action menus.
- UI-7. Status and operation progress area.

### 4.2 Visual and interaction requirements

- UI-8. Dark and light themes.
- UI-9. Resizable panels.
- UI-10. Responsive desktop layout.
- UI-11. Consistent spacing and typography; clear visual hierarchy; good contrast.
- UI-12. Keyboard-first navigation and keyboard shortcuts.
- UI-13. Context menus and tooltips.
- UI-14. Command palette.
- UI-15. Loading, empty and error states for every data view.
- UI-16. Confirmation dialogs for destructive operations.
- UI-17. No placeholder controls that look functional but do nothing. Every visible
  action either works or is explicitly marked as unavailable during development.

### 4.3 Repository tabs

- TABS-1. Multiple repositories open at the same time, one tab each.
- TABS-2. Each tab keeps independent UI state.
- TABS-3. Switching tabs does not lose staging state or UI selections.
- TABS-4. A background operation never corrupts another repository's state.
- TABS-5. Open and close tabs.
- TABS-6. Warn before closing a tab with an operation that needs attention (running
  task, merge or rebase in progress, unresolved conflicts).
- TABS-7. A tab costs nothing until it is first shown: then its repository is read and
  watched. Background fetches run for the tab in front only; a tab behind that changed is
  read again when it comes to the front.
- TABS-8. Tabs stay on one line and scroll, with arrows and a shade where there are more;
  a setting puts those that do not fit on further lines.

### 4.4 Repository dashboard

- DASH-1. Recent repositories.
- DASH-2. Favourite repositories.
- DASH-3. Repository groups.
- DASH-4. Repository path, current branch, working tree status, last commit.
- DASH-5. Repository search and quick opening.
- DASH-6. Clone repository action.
- DASH-7. Remove a repository from the dashboard without deleting local files.
- DASH-8. Foldable sections: open, favourites, groups, recent (the last 20), all. Each line
  has the owner from the remote, branch, ahead/behind and the numbers of modified, new and
  deleted files (these can be turned off). Lines are chosen with checkboxes; a section's
  fetch, pull, open and close act on the chosen ones, else on all of it, and end with one
  message that names what was not done. Only unfolded sections are read.

### 4.5 Layout reference

The product owner supplied screenshots of their current client on 2026-12-14 as the
reference for workflow and information layout. They define what goes where and which
actions are reachable from where. They do not define colours, icons, fonts or exact
styling: GitMamoru gets its own visual design (OV-13).

- REF-1. Top: repository tab strip with an add button and an overflow list. Below it a
  toolbar with repository selector, branch selector, and the actions Pull (with a mode
  menu), Push, Branch, Stash, Pop, plus search.
- REF-2. Left panel: a filter field and collapsible sections with counters: Local
  branches, Remote branches (grouped by remote), Worktrees, Merge Requests, Issues.
  The current branch is marked; branches show ahead/behind counts. The panel collapses
  to an icon rail.
- REF-3. Centre: the graph as a table with resizable, configurable columns: Branch/Tag,
  Graph, Commit message, Date/time, SHA. Ref labels show whether a ref is local, remote
  or both. The subject is followed by the dimmed beginning of the body on the same row.
- REF-4. A working-tree row sits above HEAD with counts of changed files. Other
  worktrees with uncommitted changes get their own row attached to their HEAD commit.
- REF-5. Right panel for a selected commit: message, author, date, parent hashes,
  change counts, changed files as a flat path list or a tree, and a "view all files"
  toggle. A banner offers to switch to working-directory changes when there are any.
- REF-6. Right panel for the working tree: Unstaged and Staged file lists with stage
  all / unstage all, discard all (confirmed), and the commit form: amend checkbox,
  summary with a length counter, description, commit options, commit button.
- REF-7. Opening a file replaces the graph in the centre with the diff view. Its header
  has: file path, staged/unstaged switch, File view / Diff view, Blame, History,
  previous/next hunk, unified / split layout, whitespace toggle, word wrap, and per-hunk
  actions (stage, unstage, discard hunk).
- REF-8. Commit context menu: checkout this commit; create worktree from this commit;
  create branch here; cherry-pick; rebase current branch onto this commit; reset current
  branch to this commit (soft / mixed / hard); revert; interactive rebase of the
  commit's descendants; edit commit message; drop commit; move commit up / down; copy
  SHA; copy link to the commit on the remote; compare commit against working directory;
  create tag here; create annotated tag here.
- REF-9. Excluded on purpose, although present in the reference: every built-in AI
  action (OV-1), Cloud Patches, Teams. Profiles were excluded until the owner added
  them on 2026-12-17 (PROF-1..7). Agents were excluded until the owner
  added them on 2026-12-15 (AGENT-1..6); writing commit messages, merge requests and
  explanations was added on 2026-12-16, with the user's own agent (AIW-1..6).
- REF-10. Present in the reference but absent from the brief. Added to the scope by the
  owner on 2026-12-14 (Q10): Undo/Redo of Git operations (UNDO-1..4), create patch from
  commit (COMMIT-13), embedded terminal (TERM-1..3), edit a file inside the application
  (EDIT-1..3).

---

## 5. Repository Management

- REPO-1. Open an existing repository.
- REPO-2. Clone a repository.
- REPO-3. Initialise a repository.
- REPO-4. Detect invalid repository paths.
- REPO-5. Detect bare repositories.
- REPO-6. Detect detached HEAD.
- REPO-7. Detect shallow repositories.
- REPO-8. Detect submodules.
- REPO-9. Detect Git LFS where available.
- REPO-10. Display repository information.
- REPO-11. Manage local and remote configuration.
- REPO-12. Manage Git user name and email.
- REPO-13. Display Git configuration.
- REPO-14. Repository-specific settings.
- REPO-15. Repository operations never silently modify or delete user data.

Scope note (decided 2026-12-14): submodules and LFS are detection and display only.
Operations on them (update, init, LFS pull, lock) are out of scope.

---

## 6. Commit Graph

One of the most important features. A real Git graph, not a simplified picture.

- GRAPH-1. Show commit history with author, committer, date, message and hash.
- GRAPH-2. Show local branches, remote branches, tags and HEAD.
- GRAPH-3. Show merge commits.
- GRAPH-4. Select commits, branches and tags.
- GRAPH-5. Scrolling; zoom where useful.
- GRAPH-6. Large repositories through virtualisation.

### 6.1 Correctness

- GRAPH-7. Lane allocation is based on actual parent relationships.
- GRAPH-8. Correctly represents: linear history, diverged branches, merge commits,
  octopus merges, rebased history, detached HEAD, several refs on one commit, complex
  histories with many active lanes.
- GRAPH-9. No algorithm that assumes one parent per commit.
- GRAPH-10. Rendering stays stable when filters change or history is refreshed (the same
  input gives the same layout; a refresh does not reshuffle lanes or lose the selection).
- GRAPH-11. `[A]` History is loaded incrementally (paged or streamed). Layout must work
  on a prefix of history and extend without recomputing what is already laid out.

### 6.2 Filtering

- GRAPH-12. Filter by branch, author, commit message, date range, tag, file path, and
  commit type where detectable.
- GRAPH-13. Filters are composable.
- GRAPH-12a. Decided in Phase 3, approved 2026-12-14: author, message and date filters
  mark matching commits and dim the others, because Git does not rewrite parents for
  them and hiding commits would break the graph. An "only matching" mode lists the
  matches without graph lines. The branch filter limits the graph itself.
- GRAPH-14. `[A]` "Commit type" means: merge vs non-merge, and the Conventional Commits
  prefix (`feat`, `fix`, ...) when the subject has one.

### 6.3 Highlighting a branch

- GRAPH-15. "Highlight branch" in the menu of a commit or label (owner request,
  2026-12-17; never by default) draws the branch's commits and lines brighter and fades
  the rest. Badges mark the commit it was created from and the merges into other branches;
  a bar over the graph names them and goes to them. Git does not record where a branch was
  created: it is the first commit, down the first parents, that is also on a main branch
  (`main`, `prod`, `develop`, ...), else the commit where the branch's line leaves another.

---

## 7. Branch Management

- BR-1. Create, rename, delete, checkout.
- BR-2. Create a branch from a selected commit.
- BR-3. Track a remote branch; set and unset upstream.
- BR-4. Push, pull, fetch.
- BR-5. Compare branches.
- BR-6. Show ahead/behind and divergence.
- BR-7. Prevent unsafe actions; explain clearly when Git rejects an operation.
- BR-8. `[A]` Deleting an unmerged branch, force-pushing, and checking out over local
  changes each need an explicit confirmation that states the consequence. Force push uses
  `--force-with-lease`.

---

## 8. Commit Management

- COMMIT-1. Create a commit.
- COMMIT-2. Amend the last commit.
- COMMIT-3. Edit a commit message.
- COMMIT-4. Sign commits when signing is configured.
- COMMIT-5. Cherry-pick.
- COMMIT-6. Revert.
- COMMIT-7. Reset to a commit: soft, mixed, hard.
- COMMIT-8. Destructive operations show a confirmation that explains the consequences.
- COMMIT-9. Never run a hard reset without explicit user confirmation.
- COMMIT-10. Show operation results and errors clearly.
- COMMIT-11. `[A]` Editing the message of HEAD is an amend; editing an older commit is a
  reword through interactive rebase and belongs to Phase 5.
- COMMIT-12. `[A]` Hooks run as Git runs them; hook output and hook failures are shown to
  the user. No silent `--no-verify`.
- COMMIT-13. Create a patch file from one commit or a range (`git format-patch`), saved
  where the user chooses; optionally copy the patch to the clipboard.

### 8.1 Undo and Redo

Decision 2026-12-14 (REF-10).

- UNDO-1. Undo and Redo buttons in the toolbar (as in the reference) and shortcuts
  (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y) outside text fields.
- UNDO-2. Undo covers operations made in GitMamoru that Git can reverse exactly: commit,
  amend, checkout, branch create / delete / rename, reset, merge, rebase, cherry-pick,
  revert, discard of staged-only changes. It uses the reflog and recorded ref values,
  never a guess. Operations that changed a remote (push, remote branch delete) and
  discarded uncommitted work that Git never stored cannot be undone, and the button says
  so in its tooltip.
- UNDO-3. Before undoing, the button's tooltip names the operation and the result
  ("Undo commit abc1234"). Undo refuses, with an explanation, when the repository has
  changed since the operation (for example a new commit on top, or uncommitted changes
  that would be overwritten).
- UNDO-4. The history is per repository and kept for the session only.

---

## 9. Staging and Working Tree

- STAGE-1. Show modified, added, deleted, renamed and untracked files.
- STAGE-2. Stage and unstage individual files.
- STAGE-3. Stage all and unstage all.
- STAGE-4. Discard changes, with confirmation.
- STAGE-5. Open a file's diff.
- STAGE-6. Partial staging: stage and unstage individual hunks.
- STAGE-7. Partial staging: stage and unstage individual lines where technically
  supported.
- STAGE-8. Handle files with complex changes correctly.
- STAGE-9. Partial staging never modifies the user's working files. Use Git's patch and
  index mechanisms (build a patch, `git apply --cached`, reverse for unstage).
- STAGE-10. `[A]` Edge cases to cover explicitly: files without a trailing newline, CRLF
  files, mode-only changes, renames with edits, binary files, paths with spaces, unicode
  or newlines, conflicted files, intent-to-add files.
- STAGE-11. A file moved in the working tree is one renamed entry before it is staged, found
  with Git's own rename detection on a copy of the index. Actions on it take both names.
- STAGE-12. A folder in the tree of changes has a menu: stage or unstage, discard (with
  confirmation), ignore, stash, save as a patch, open in the file manager. It acts on the
  files of that folder shown in its list.

---

## 10. Diff Viewer

- DIFF-1. Side-by-side and unified views.
- DIFF-2. Syntax highlighting.
- DIFF-3. Word-level diff.
- DIFF-4. Hunk navigation and file navigation.
- DIFF-5. Expand and collapse unchanged sections.
- DIFF-6. Binary file detection.
- DIFF-7. Image diff where practical.
- DIFF-8. Rename detection.
- DIFF-9. Added and deleted line indicators.
- DIFF-10. Clear indication of staged versus unstaged changes.
- DIFF-11. Large files do not freeze the interface (virtualised rendering, size limits
  with an explicit "load anyway" action, highlighting off the main thread).
- DIFF-12. Ctrl+F searches a diff (also in a commit, a comparison, a file's history or a
  merge request), blame and the editor: matches are marked and counted, Enter, F3 and
  Shift+F3 step through them, Escape closes the search before the view.
- DIFF-13. Annotations on demand: date and author of every line next to its number, removed
  lines from the older version, with a menu for the commit; none for lines not committed.

### 10.1 Editing Files

Decision 2026-12-14 (REF-10).

- EDIT-1. A text file of the working tree can be opened in an editor inside the
  application (from the file list, the diff and file history), with syntax colours,
  line numbers and search.
- EDIT-2. Saving writes the file in place, keeping its line endings and encoding; a file
  changed on disk since it was opened is not overwritten without a confirmation.
- EDIT-3. Binary files, very large files and files outside the working tree cannot be
  edited.

---

## 11. Merge and Rebase

- MERGE-1. Merge branches.
- MERGE-2. Rebase branches; continue, abort, and skip a commit where supported.
- MERGE-3. Interactive rebase: squash, reorder, edit, drop (and reword, see COMMIT-11).
- MERGE-4. Graphical conflict resolution interface.

### 11.1 Conflict resolution

- CONF-1. Show base, ours and theirs versions.
- CONF-2. Manual editing.
- CONF-3. Side-by-side comparison.
- CONF-4. Conflict navigation.
- CONF-5. Mark as resolved.
- CONF-6. Continue the merge or rebase; abort the operation.
- CONF-7. Never overwrite a conflicted file without explicit user action.
- CONF-8. Preserve user changes during conflict resolution.
- CONF-9. `[A]` The application recognises an in-progress merge, rebase, cherry-pick or
  revert when a repository is opened (including one started outside the application) and
  offers continue or abort. Aborting is a confirmed action.
- CONF-10. Proactive conflict detection (decision 2026-12-14, Q12, from the reference):
  while working on a branch, the application warns when its commits would conflict
  with its merge target (the upstream's default branch, or a target the user picks),
  and lists the conflicting files. The check runs in the background after fetch and
  after commits, without touching the working tree or the index
  (`git merge-tree --write-tree`, Git 2.38+; on older Git the check is unavailable and
  says so). It can be turned off globally and per repository.

---

## 12. Stash and Tags

- STASH-1. Create a stash, with an optional message.
- STASH-2. Include untracked files where supported.
- STASH-3. List, apply, pop, drop.
- STASH-4. Show a stash's diff.
- STASH-5. `[A]` Drop needs confirmation. A pop that conflicts keeps the stash, as Git
  does, and the UI says so.

- TAG-1. Create lightweight and annotated tags.
- TAG-2. Delete a tag.
- TAG-3. Push a tag; fetch tags.
- TAG-4. Show tag information.
- TAG-5. Checkout a tag (results in detached HEAD; the UI says so).

---

## 13. Worktree Manager

- WT-1. List worktrees with path, associated branch and status.
- WT-2. Create a worktree: from an existing branch, or with a new branch.
- WT-3. Remove a worktree.
- WT-4. Open a worktree in a new application tab.
- WT-5. Respect Git's worktree restrictions (a branch checked out in one worktree cannot
  be checked out in another).
- WT-6. Never allow accidental deletion of uncommitted work (no silent `--force`).

---

## 14. File History and Blame

- HIST-1. Show a file's commit history with author, date and message.
- HIST-2. Follow renames.
- HIST-3. Open a historical version of the file.
- HIST-4. Compare two historical versions.
- HIST-5. Open the related commit in the graph.

- BLAME-1. Line-by-line authorship with hash, author, date and message.
- BLAME-2. Navigate to the corresponding commit.
- BLAME-3. Show the relevant historical diff.
- BLAME-4. Handle renamed files and large files correctly.

---

## 15. Branch Comparison

- CMP-1. Compare any two branches, including local against remote.
- CMP-2. Compare a branch against a selected commit.
- CMP-3. Show ahead and behind commits.
- CMP-4. Show changed files, file diffs and commit differences.
- CMP-5. Compare tags where appropriate.

---

## 16. Generic Remote Operations

Part of the Local Git Core. No dependency on GitLab.

- REMOTE-1. List, add, edit, remove remotes.
- REMOTE-2. Fetch, pull, push, set upstream.
- REMOTE-3. Show remote branches and tracking status.
- REMOTE-4. Handle authentication errors.
- REMOTE-5. Use the configured Git transport and credential mechanisms (SSH agent, SSH
  keys, credential helpers).
- REMOTE-6. GitLab API credentials and Git transport credentials are separate concerns.
- REMOTE-7. Ordinary Git remotes work when no GitLab account is configured.
- REMOTE-8. `[A]` When Git or SSH needs a username, password, passphrase or host-key
  confirmation, the application shows its own prompt through an askpass helper. Nothing
  typed there is logged or stored by the application; storing is left to the user's Git
  credential helper.

---

## 17. GitLab Integration

The only provider in the initial release: GitLab.com and self-hosted instances.

### 17.1 Accounts

- GL-ACC-1. Add and remove accounts.
- GL-ACC-2. Multiple accounts and multiple instances.
- GL-ACC-3. Configure the instance URL.
- GL-ACC-4. Authenticate with a Personal Access Token.
- GL-ACC-5. OAuth 2.0 where practical and supported. Decision 2026-12-14: not in the
  initial release; Personal Access Token is sufficient.
- GL-ACC-6. Validate credentials.
- GL-ACC-7. Show account information.
- GL-ACC-8. Handle token expiration and revocation.

### 17.2 Credential security

- GL-SEC-1. Never store tokens in plaintext.
- GL-SEC-2. Use Linux Secret Service / libsecret or another appropriate secure store.
- GL-SEC-3. Never store tokens in SQLite.
- GL-SEC-4. Never expose tokens to frontend logs.
- GL-SEC-5. Never include tokens in error messages.
- GL-SEC-6. API authentication is separate from Git transport authentication, with one
  exception decided by the owner on 2026-12-15, as in the reference: when Git over
  HTTPS asks for credentials of a server where a GitLab account is connected, the
  application answers with that account's user name and token. The token goes to the
  Git process through the askpass socket only, never to the frontend; SSH and other
  servers are not affected.
- GL-SEC-7. Disconnecting an account removes its stored credentials.
- GL-SEC-8. `[A]` Tokens stay in the Rust backend. The frontend receives account
  metadata only and never the token value, not even masked.
- GL-SEC-9. `[A]` If no Secret Service is available, the application says so and offers
  a session-only token held in memory. It never falls back to a file.

### 17.3 Projects

- GL-PROJ-1. List and search projects.
- GL-PROJ-2. List groups and browse subgroups.
- GL-PROJ-3. Show project details and project URL.
- GL-PROJ-4. Clone a project.
- GL-PROJ-5. Associate a local repository with a GitLab project.
- GL-PROJ-6. Show project branches and tags.
- GL-PROJ-7. Show project members where permissions allow.

### 17.4 Merge requests

- GL-MR-1. List, filter and search.
- GL-MR-2. Create and edit.
- GL-MR-3. Assign users; add reviewers where supported; add labels.
- GL-MR-4. Show source and target branches.
- GL-MR-5. Show changes and diffs, commits, approvals.
- GL-MR-6. Approve where permitted.
- GL-MR-7. Merge where permitted.
- GL-MR-8. Close; reopen where permitted.

### 17.5 Code review

Dropped by the owner on 2026-12-16: code review and discussions are not part of the
application (reviews are done on GitLab; "Open on GitLab" leads there). Kept for
reference only.

- GL-CR-1. Show merge request discussions.
- GL-CR-2. Add general comments and inline comments.
- GL-CR-3. Reply to discussions.
- GL-CR-4. Resolve discussions; reopen where supported.
- GL-CR-5. Show review status and approvals.

### 17.6 Issues

- GL-ISS-1. List and search.
- GL-ISS-2. Create, edit, close, reopen.
- GL-ISS-3. Assign users; manage labels.
- GL-ISS-4. Add comments.
- GL-ISS-5. Show issue details.

### 17.7 CI/CD

- GL-CI-1. Show pipelines, their status and history.
- GL-CI-2. Show jobs and job status.
- GL-CI-3. View job logs.
- GL-CI-4. Trigger pipelines where permitted.
- GL-CI-5. Retry and cancel jobs where permitted.

### 17.8 Releases

- GL-REL-1. List releases and show release details.
- GL-REL-2. Create releases where permitted.
- GL-REL-3. Show release assets and associated tags.

### 17.9 API behaviour

- GL-API-1. REST is the primary integration; GraphQL only where it gives a clear
  advantage.
- GL-API-2. Pagination.
- GL-API-3. Rate limits.
- GL-API-4. Permission errors.
- GL-API-5. Features missing on older self-hosted versions.
- GL-API-6. Network failures.
- GL-API-7. Expired tokens.
- GL-API-8. Clear error messages.
- GL-API-9. Local Git operations are never blocked when GitLab is unavailable.
- GL-API-10. GitLab API logic lives only in the GitLab provider module. No GitLab calls
  in generic Git services or in UI components.
- GL-API-11. `[A]` Actions the current user may not perform are disabled with the reason
  shown, based on the permissions GitLab reports, rather than failing after a click.

---

## 18. Security and Reliability

Mandatory.

- SEC-1. Secure token storage.
- SEC-2. Input validation.
- SEC-3. Safe process execution; no shell command injection.
- SEC-4. Safe file path handling.
- SEC-5. Explicit confirmation for destructive operations.
- SEC-6. Protection against accidental data loss.
- SEC-7. Centralised error handling.
- SEC-8. Operation cancellation where safe.
- SEC-9. Background task management.
- SEC-10. Repository operation locking.
- SEC-11. Crash-safe application state.
- SEC-12. Logging without secrets.
- SEC-13. Clear operation status.
- SEC-14. Never silently discard user changes.
- SEC-15. Never silently ignore Git errors.
- SEC-16. Never report success before Git or the relevant API confirms it.
- SEC-17. `[A]` Tauri capabilities and CSP are restricted to what the application uses.
  No remote content is loaded into the webview; text from GitLab (Markdown, job logs) is
  sanitised before rendering.
- SEC-18. `[A]` Cancelling never leaves a repository half-written by the application.
  Operations that cannot be interrupted safely are not cancellable and the UI says so.
- SEC-19. `[A]` Opening a repository does not run code from it. Repository-controlled
  configuration that executes commands (`core.fsmonitor`, `core.sshCommand`, hooks, diff
  and filter drivers) is a known Git risk; Git's own `safe.directory` check is respected
  and never bypassed by the application.

---

## 19. Performance

- PERF-1. Git operations run in the background; frontend communication is asynchronous.
- PERF-2. Virtualised commit graph.
- PERF-3. Virtualised file lists.
- PERF-4. Efficient diff rendering.
- PERF-5. No unnecessary full repository refreshes.
- PERF-6. Cache derived metadata where appropriate; invalidate correctly after Git
  operations.
- PERF-7. No excessive Git process creation.
- PERF-8. No unnecessary API requests.
- PERF-9. Repositories with very long histories remain usable.
- PERF-10. Test with both small and large repositories.
- PERF-11. Measurable targets, on a repository the size of the Linux kernel (about 1.3
  million commits): first graph rows visible within 2 seconds of opening, scrolling at
  60 fps, status refresh under 1 second in a warm cache. Confirmed by the owner on
  2026-12-14 (Q8).

---

## 20. Settings and Developer Experience

- SET-1. Theme.
- SET-2. Default repository directory.
- SET-3. Default Git executable.
- SET-4. Git user name and email.
- SET-5. Default branch behaviour. Settled with the owner on 2026-12-14, after the
  reference's "General" settings:
  - SET-5a. What the toolbar Pull button does: fetch all, or pull (fast-forward if
    possible, fast-forward only, rebase). Default: fast-forward if possible.
  - SET-5b. Auto-prune: fetch removes remote-tracking branches deleted on the remote.
  - SET-5c. Default branch name for new repositories.
  - SET-5d. Auto-fetch interval in minutes, 0 to 60, 0 turns it off; default 1. Fetches
    the open repositories in the background, never asks for a password and reports a
    failure once until a fetch succeeds.
  - SET-5e. Remember tabs: reopen the last session's repository tabs at start.
  - SET-5f. Delete `.orig` files left by a merge tool after a merge (Phase 5, with
    conflict resolution).
  - Not taken from the reference: "keep submodules up to date" (submodules are detected
    only, §5 scope note); "show all commits", "initial commits in graph" and "lazy load
    commits" (the graph always loads rows on demand, PERF-2); "proactive conflict
    detection with the target branch" became CONF-10.
- SET-6. Diff preferences.
- SET-7. Graph preferences.
- SET-8. Keyboard shortcuts; configurable where practical.
- SET-9. GitLab accounts and instances.
- SET-10. Notifications.
- SET-11. Application updates: at the start and every ten minutes the application looks for a
  newer release on GitHub (can be turned off) and tells about it under a bell in the tab
  strip; each message has the download of the package (DEB or RPM, by the system) and a link to the release page. The package is
  checked against the SHA-256 published by GitHub; a DEB is opened in the system's
  installer, an RPM is installed with dnf after the system asked for the password.
  The first time a version is found, a notice with the same actions is also shown and
  stays until it is closed. When the installer has finished, both offer a restart, which
  asks first if it would end unfinished work.
- SET-12. Command palette for frequently used actions.
- SET-13. Interface language (see I18N).

### 20.00 Agents in Worktrees

Decision 2026-12-15 (owner): as the "Agents" view of the reference.

- AGENT-1. The left panel switches between the branch list and an "Agents" view: one
  card per worktree with its branch, folder, the numbers of added and modified files,
  the main and current worktree marked, and the state of its agent session.
- AGENT-2. "Start Claude Code Session" creates a worktree (new branch, folder next to the
  repository) and starts the agent in it; a quick button starts the default agent in the
  current worktree; a card's menu starts an agent in that worktree.
- AGENT-3. Agents are the user's own command-line programs, started in a terminal in the
  worktree folder: Claude Code (`claude`) by default; more commands can be added in the
  settings (for example `codex`, `aider`). The application sends nothing anywhere itself.
- AGENT-4. For Claude Code the card shows "Thinking", "Waiting for input" or "Done",
  from Claude Code hooks passed with `--settings` for that session only; the user's
  Claude Code configuration is not changed. Other commands show "Running" or "Ended".
- AGENT-5. Clicking a card shows the session's terminal in the centre; it can be stopped;
  sessions run on while other views are shown.
- AGENT-6. Closing the repository tab with running sessions asks first and ends them.

### 20.01 Writing with the User's Agent

Decision 2026-12-16 (owner): as the reference's AI commit message, pull request and
"Explain changes" actions, but done by the user's own agent program.

- AIW-1. The application gathers the changes (Git output, cut beyond 100 000
  characters; images, binary files and files with more changed lines than a setting,
  400 by default, are given by name only, without their content), adds the user's instructions and runs the agent command from the
  settings in the repository folder through the login shell; the request goes to its
  standard input and the answer is read from its output. It stops after 5 minutes; an
  error shows the agent's own output.
- AIW-2. Commit form: a ✦ button next to the summary fills the summary and description
  from the staged changes (the last commit's when amending with nothing staged), with
  the branch name and recent titles for the style.
- AIW-3. New merge request dialog: "Write with agent" fills the title and description
  from the commits and changes of the source branch against the target.
- AIW-4. Commit details: "Explain changes" shows the agent's explanation of the commit in
  a dialog, to read or copy.
- AIW-5. Settings > Agent writing: the agent command (default `claude -p`), global
  instructions, and per kind (commit message, merge request, explanation) an optional
  command of its own and instructions, with ready-made phrases to add (Conventional
  Commits, 50 character limit, issue numbers, testing instructions, bullet points…).
- AIW-7. Conflict view: "Resolve with agent" gives the agent each conflict of the file
  with 15 lines around it, both sides and the base when Git wrote it, and puts its
  resolutions into the output, to check, edit and save as usual (as the reference's
  "Auto-resolve with AI").
- AIW-6. Nothing is written without the user asking; the answer only fills the fields,
  which stay editable, and nothing is committed or sent without the usual buttons.

### 20.0 Embedded Terminal

Decision 2026-12-14 (REF-10).

- TERM-1. A terminal panel at the bottom of the repository view (toolbar button
  "Terminal" and a shortcut), started in the repository root with the user's login
  shell.
- TERM-2. One terminal per repository tab; it survives switching tabs and closes with
  the tab. Copy, paste, resize and scrollback work.
- TERM-3. The terminal runs as the user with the user's environment; GitMamoru does not
  inject credentials into it. After a command in the terminal, the repository view
  refreshes as for any outside change.

### 20.1 Localisation

Decision 2026-12-14.

- I18N-1. The interface ships in English, Russian and Ukrainian (Ukrainian added at the
  owner's request on 2026-12-14).
- I18N-2. A user can add another language by supplying a translation file, without
  rebuilding the application. The file format and its location are documented.
- I18N-3. No user-visible string is hard-coded in components; all go through the
  translation layer from Phase 1 on. English is the fallback for missing keys.
- I18N-4. Git output and GitLab content are shown as received and are not translated.
  Parsing never depends on the interface language (EXEC-11).
- I18N-5. A user-supplied translation file is treated as untrusted text: it cannot
  inject markup or scripts.

---

## 21. Engineering Decisions Proposed During Analysis `[A]`

Recommendations to be settled in Phase 0. None is binding until approved.

- DEC-1. Decided (confirmed 2026-12-14). Minimum platforms: Ubuntu 22.04, Debian 12,
  Linux Mint 21; since 2026-12-29 also Fedora 44. Tauri 2 needs WebKitGTK 4.1, which older releases do not ship. Minimum
  Git follows from that: 2.34.
- DEC-2. Graph layout runs in Rust and is sent to the frontend as rows with lane and edge
  data; the frontend only draws. Drawing uses Canvas for lanes and edges with virtualised
  DOM rows for text. This keeps layout testable and off the UI thread.
- DEC-3. Secret storage through the Secret Service D-Bus API (GNOME Keyring, KWallet).
- DEC-4. Decided: authentication is by Personal Access Token only. OAuth is out of the
  initial release; the account model must not prevent adding it later.
- DEC-5. A file-system watcher on the repository refreshes status and refs when the
  repository changes outside the application, debounced, and using only read commands
  that take no optional locks.
- DEC-6. Interactive rebase is driven by supplying the todo list through
  `GIT_SEQUENCE_EDITOR`, and message edits through `GIT_EDITOR`, both pointing at a
  helper of the application. No terminal editor is launched.
- DEC-7. Application files follow the XDG Base Directory specification: database in the
  data directory, settings in the config directory, logs in the state directory.
- DEC-8. Updates (AppImage dropped 2026-12-16): AppImage through the Tauri updater with
  signed artefacts; DEB and RPM updated
  by installing a newer package, which the application downloads (SET-11); Flatpak
  through its own mechanism.
- DEC-9. Decided: English and Russian, extensible by file (I18N-1..5).
- DEC-10. Decided: no telemetry (OV-15).

---

## 22. Testing Rules `[A]`

- TEST-1. Tests never touch a real user repository. Every Git test builds its own
  repository in a temporary directory, with `HOME`, `XDG_CONFIG_HOME` and
  `GIT_CONFIG_GLOBAL` redirected so the user's Git configuration is neither read nor
  written.
- TEST-2. Manual verification of destructive operations uses throwaway repositories.
- TEST-3. Fixture repositories are created by scripts, so each scenario in Phase 8 is
  reproducible: octopus merge, criss-cross merge, long linear history, many parallel
  branches, renames, conflicts, detached HEAD, shallow clone, bare repository, worktrees.
- TEST-4. The graph layout has golden tests: fixed input history, expected lanes and
  edges.
- TEST-5. GitLab provider tests run against recorded HTTP responses. Live verification
  against GitLab.com and a self-hosted instance needs accounts supplied by the product
  owner (Q5) and never runs against production projects without permission.
- TEST-6. Standing checks for every phase: `cargo fmt --check`, `cargo clippy` with
  warnings denied, `cargo test`, `tsc --noEmit`, lint, frontend unit tests, and a full
  `tauri build`.

---

## 23. Development Process

Development is strictly incremental. Do not generate the whole application in one step,
and do not implement every feature at once. Each phase produces a working, testable
result.

Before starting a phase:

1. Review the current project structure.
2. Understand the existing architecture and completed functionality.
3. Identify dependencies.
4. Define the implementation scope.
5. Define acceptance criteria (written into `ROADMAP.md`, citing requirement IDs).
6. Identify risks.

After completing a phase:

1. Build the application.
2. Run the relevant tests.
3. Fix compilation and runtime errors.
4. Verify the functionality manually where possible.
5. Update documentation.
6. Report what was implemented.
7. Report known limitations.
8. Identify the next phase.

Rules:

- PROC-1. Never claim a phase is complete when its functionality is partial.
- PROC-2. Do not start the next phase until the current one is reviewed and approved by
  the product owner.
- PROC-3. `[A]` A phase report separates three things: verified by an automated test,
  verified by hand (with what was done), and not verified.
- PROC-4. `[A]` Version control for this project: work on branches created without
  upstream tracking; no pushes and no commits to `main`, `master` or `prod` unless the
  product owner asks.
- PROC-5. `[A]` Documentation and code comments are written in English.

---

## 24. Phases

Each phase lists the requirement groups it must satisfy. Lines marked `[A]` settle where
an item belongs when the original brief left it unassigned or assigned it twice.

### Phase 0: Architecture and UI Design

Tasks: initialise the project; configure Tauri 2, Rust, React, TypeScript, Vite, Tailwind
CSS and Zustand; define frontend/backend communication, error handling, repository data
models, provider interfaces, the SQLite schema and secure credential storage; design the
main layout; define navigation, themes and reusable UI components.

Deliverable: a documented architecture and a running application skeleton.

The first response for Phase 0 must contain, before any implementation:

1. Proposed project architecture.
2. Proposed directory structure.
3. Main frontend modules.
4. Main Rust backend modules.
5. GitLab provider abstraction.
6. Database schema proposal.
7. Secure credential storage strategy.
8. Initial UI layout proposal.
9. Dependency list.
10. Architectural risks and technical decisions.
11. Phase 0 implementation checklist.

Explain important trade-offs briefly. Phase 0 needs review and approval before Phase 1.

Covers: STACK, EXEC (design only), ARCH, DEC, and the open questions in §29.

### Phase 1: UI Shell

Main window, sidebar, repository dashboard, repository tabs, main workspace, empty
states, settings, theme switching, command palette structure, navigation, resizable
panels.

- Development fixtures only where necessary, clearly identified as development-only, and
  never presented as real repository data.
- `[A]` Fixtures are excluded from release builds at compile time and are removed once
  Phase 2 provides real data.
- `[A]` Controls whose backend arrives in a later phase are hidden or marked unavailable
  (UI-17). This applies to favourites and groups (Phase 6), Git-related settings
  (Phase 2) and GitLab settings (Phase 7).

Deliverable: a complete navigable UI shell.

Covers: UI-1..17, REF-1..9 (layout), TABS-1, TABS-2, TABS-5, DASH (layout), SET-1,
SET-12 (structure), SET-13, I18N-1..5.

### Phase 2: Real Git Foundation

Git executable detection, repository discovery, open, initialise, clone, repository
metadata, current branch, working tree status, local configuration, remote listing,
background operation infrastructure.

All displayed repository data comes from real Git operations.

Deliverable: an application that opens and inspects real Git repositories.

Covers: EXEC-1..13, REPO-1..15, REMOTE-1 (list only), DASH-1, DASH-4..7, SET-2..4,
SEC-3, SEC-9, SEC-10, CONF-9 (detection only), DEC-5.

### Phase 3: Real Commit Graph

History retrieval, commit metadata, parent relationships, branch and tag references,
HEAD, lane allocation, merge representation, rendering, virtualisation, filters.

- `[A]` Filters in this phase: branch, author, message, date range, composable
  (GRAPH-13). Tag, file path and commit type filters arrive in Phase 6 as "advanced graph
  filtering".

Deliverable: an accurate, interactive commit graph.

Covers: GRAPH-1..11, GRAPH-12 (partly), GRAPH-13, RENDER-1..5, PERF-2, PERF-9, SET-7.

### Phase 4: Daily Git Workflow

File status, staging, unstaging, partial staging, diff viewer, commit creation, amend,
branch creation, checkout, rename, delete, push, pull, fetch, remote management.

- `[A]` Also here: upstream tracking, set and unset upstream, ahead/behind (BR-3, BR-6),
  commit signing (COMMIT-4), authentication prompts (REMOTE-8).

Deliverable: a functional daily Git client.

Covers: STAGE-1..12, DIFF-1..13, COMMIT-1, COMMIT-2, COMMIT-4, COMMIT-10, COMMIT-12,
BR-1..4, BR-6..8, REMOTE-1..8, PERF-3, PERF-4, SET-5, SET-6.

### Phase 5: Advanced Git Operations

Merge, rebase, interactive rebase, cherry-pick, revert, reset, conflict resolution,
stash, tags.

Deliverable: a client supporting advanced Git workflows.

Covers: MERGE-1..4, CONF-1..10, COMMIT-3, COMMIT-5..9, COMMIT-11, COMMIT-13, STASH-1..5,
TAG-1..5, UNDO-1..4.

### Phase 6: Advanced Repository Tools

Worktree manager, file history, rename detection, blame, branch comparison, advanced
graph filtering, repository groups, repository favourites, multiple repository tab
improvements.

- `[A]` Also here: configurable keyboard shortcuts (SET-8) and notifications (SET-10).

Deliverable: a complete local Git management experience.

Covers: AGENT-1..6, WT-1..6, HIST-1..5, BLAME-1..4, CMP-1..5, BR-5, GRAPH-12 (rest), GRAPH-14,
DASH-2, DASH-3, TABS-3, TABS-4, TABS-6, SET-8, SET-10, TERM-1..3, EDIT-1..3.

### Phase 7: GitLab Integration

In this order:

1. Instance configuration.
2. Secure credential storage.
3. Authentication.
4. Account management.
5. Project listing and search.
6. Repository association.
7. Merge request listing and details.
8. Merge request creation and management.
9. Code review and discussions.
10. Issues.
11. CI/CD pipelines and jobs.
12. Releases.

Test against both GitLab.com and a self-hosted instance.

Deliverable: a fully functional GitLab integration.

Covers: all GL-* groups, ARCH-B, ARCH-C, SET-9.

### Phase 8: Testing and Stabilisation

Unit, integration, backend, frontend, UI workflow, security, performance and Linux
environment testing.

Scenarios that must be covered: large repositories; complex histories; multiple merge
parents; diverged branches; detached HEAD; renamed files; partial staging; merge
conflicts; rebase conflicts; worktrees; multiple open tabs; interrupted operations;
invalid repository paths; missing Git executable; network failures; GitLab API rate
limits; expired GitLab tokens; self-hosted GitLab; different GitLab permissions.

Tests are written in every phase (§26). This phase closes gaps; it is not where testing
starts.

Deliverable: a stable application with no known critical or high-priority defects.

Covers: SEC-1..19, PERF-1..11, TEST-1..6.

### Phase 9: Linux Production Release

DEB and RPM (AppImage dropped 2026-12-16), optional Flatpak, application icon, desktop entry, application metadata,
versioning, release notes, installation instructions, update strategy, uninstallation
instructions.

Verify installation and execution on Linux Mint, Ubuntu and Debian.

Deliverable: a production-ready Linux desktop application.

Covers: PKG-1..4, SET-11, DEC-8.

### Phase 10: macOS Support

The same application on macOS 13 or later, on Apple Silicon and Intel (owner decision,
2026-12-17; built and tested on the Macs of GitHub Actions, then checked by hand on a
rented or borrowed one). Started after the
Linux production release, so Linux behaviour is settled first.

- MAC-1. Platform-neutral code where Linux tools are called today: opening files and
  folders (instead of `xdg-open`), the rebase sequence editor used by reword (no
  dependency on GNU `sed -i`), the runtime directory for askpass sockets, the data
  migration that only applies to Linux.
- MAC-2. Keyboard shortcuts use Cmd where Linux uses Ctrl; the shortcut table and the
  command palette show the macOS names.
- MAC-3. macOS conventions: application menu (About, Settings, Quit), window controls,
  native file dialogs, system font.
- MAC-4. Git from the Xcode Command Line Tools or Homebrew is detected; the minimum
  version check and the error when Git is missing explain how to install it on macOS.
- MAC-5. CI builds and runs all tests on a macOS runner; a universal `.dmg` is produced.
- MAC-6. Signing and notarisation with an Apple Developer ID, once the owner decides to
  distribute builds; until then unsigned builds with documented first-start steps.

Verify on Apple Silicon and Intel hardware.

Deliverable: a macOS build with the same features as the Linux one.

Covers: MAC-1..6.

### Phase 11: GitHub and Bitbucket

Product decision (owner, 2026-12-16): GitHub (github.com and GitHub Enterprise Server)
and Bitbucket Cloud, with the same features as GitLab (§17, without code review, which
is dropped for every provider). Sign-in with a pasted token. Bitbucket Data Center,
Gitea, Forgejo and Azure DevOps stay candidates that need a new decision.

- PRV-1. One provider-neutral model for accounts, projects, pull/merge requests, issues,
  CI runs and jobs, releases and users; provider API logic only in its provider module
  (GL-API-10 for every provider).
- PRV-2. Each account reports its capabilities; a feature the provider lacks is hidden or
  disabled with the reason, never offered and then failing.
- PRV-3. The interface uses the provider's words (merge request or pull request,
  pipeline or workflow run) and mark.
- PRV-4. Existing GitLab accounts, tokens and repository links survive the update.
- PRV-5. GitHub: accounts with a personal access token (github.com and Enterprise
  Server), repositories, pull requests, issues, Actions, releases; GL-API-1..9 apply
  (pagination by `Link` headers, primary and secondary rate limits).
- PRV-6. Bitbucket Cloud: accounts with an Atlassian API token and email, workspaces and
  repositories, pull requests (no assignees, labels or reopening, which Bitbucket does
  not have), issues where enabled, Pipelines; no releases.
- PRV-7. Tokens of every provider follow GL-SEC-1..9.

Deliverable: GitHub and Bitbucket Cloud integrations equal to the GitLab one.

Covers: PRV-1..7.

### Phase 12: Profiles

Product decision (owner, 2026-12-17): work and personal projects kept apart in profiles.

- PROF-1. Profiles with a name and a colour are made, edited and deleted in the settings.
  Data from before goes to the first profile. The profile in use cannot be deleted.
- PROF-2. The profile in use is shown at the end of the tab strip and switched there. Each
  profile has its own tabs (restored after a switch and after a restart), dashboard
  repositories, favourites and groups. A repository may be in several profiles and can be
  moved between them.
- PROF-3. A profile may set the commit author. It wins over the user's global
  configuration and loses to the repository's own; no file of the user is changed.
- PROF-4. A profile may name an SSH key file, offered first and without the agent's other
  keys. Only the path is stored. The same order of precedence applies.
- PROF-5. Provider accounts belong to profiles. A Git prompt is answered only with
  accounts of the profile its command was started in. A token is deleted with the last
  profile that uses its account.
- PROF-6. Terminals and agents of a profile that is left keep running and are found again
  on return. Commands under way finish with the profile they were started in. Unsaved
  edits ask first. Background fetches run for the profile in use.
- PROF-7. Everything else (theme, language, shortcuts, views) is shared.

Deliverable: separate profiles for tabs, repositories, accounts, author and SSH key.

Covers: PROF-1..7.

---

## 25. Mandatory Development Rules

### No fake functionality

- RULE-1. No non-functional buttons.
- RULE-2. No fake success notifications.
- RULE-3. No mock data in production.
- RULE-4. No simulated Git operations.
- RULE-5. Never pretend an API operation succeeded.
- RULE-6. No unfinished functionality hidden behind misleading UI. An unimplemented
  feature is hidden or clearly marked as unavailable during development.

### No shortcuts in the Git implementation

- RULE-7. Use real Git behaviour.
- RULE-8. Respect the user's working tree and the Git index.
- RULE-9. Handle merge and rebase states, detached HEAD, multiple parents and unusual
  repository states.
- RULE-10. Preserve user data; test destructive operations carefully.

### Code quality

- RULE-11. TypeScript strict mode; consistent Rust types and error handling.
- RULE-12. Reasonably small components; business logic separated from UI.
- RULE-13. No duplicated code, no giant service files, no unnecessary dependencies.
- RULE-14. Document important architectural decisions.
- RULE-15. Meaningful tests.
- RULE-16. Follow the established conventions of each language and framework.

### Documentation

- RULE-17. Maintain `README.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `ROADMAP.md`,
  `CHANGELOG.md`, documentation for important Git workflows, documentation for GitLab
  authentication and configuration, and Linux build and packaging instructions.
- RULE-18. Update documentation when architecture or behaviour changes.

### Repository safety

- RULE-19. Never delete or overwrite user repository data without explicit confirmation.
- RULE-20. Never silently discard uncommitted changes.
- RULE-21. Never run destructive Git commands automatically.
- RULE-22. Never assume a repository is safe to modify because it opened successfully.

Destructive commands, for the purpose of these rules `[A]`: `reset --hard`,
`checkout`/`restore` that overwrites changes, `clean`, `branch -D`, `push --force*`,
`stash drop`/`clear`, `worktree remove --force`, `rebase` (rewrites history), `tag -d`,
remote branch or tag deletion, and aborting an operation with resolved work in it.

---

## 26. Definition of Done

A feature is complete only when:

1. Its backend implementation exists.
2. Its frontend interface is connected to the backend.
3. It handles success and failure cases.
4. It handles relevant edge cases.
5. It has appropriate tests.
6. It does not introduce regressions.
7. Its UI behaviour is verified.
8. Its documentation is updated where necessary.

A phase is complete only when all its acceptance criteria are satisfied.

The application is production-ready only when:

- Core local Git functionality works reliably.
- The commit graph correctly represents real Git history.
- Daily and advanced Git workflows work.
- GitLab integration works with GitLab.com and self-hosted instances.
- Credentials are stored securely.
- Large repositories remain usable.
- No critical or high-priority known defects remain.
- Linux packages install and run correctly.
- No production mock data or non-functional controls remain.

---

## 27. Development Environment Notes

State of the development machine when this file was written (2026-12-14):

- Linux Mint 22.3, Git 2.43.0, Node.js 22.
- Rust 1.100 was installed with `rustup` on 2026-12-14.
- The Tauri 2 system packages are not installed (list in `DEVELOPMENT.md`). They need
  `sudo`, so the owner installs them. Until then the Tauri shell cannot be compiled.
- The project directory is not yet a Git repository.

---

## 28. Gaps Found in the Original Brief

Things the brief did not specify and that affect the design. Each has a proposed answer
elsewhere in this file.

| Gap | Proposal |
| --- | --- |
| Credential and passphrase prompts for SSH/HTTPS remotes | REMOTE-8 |
| Reacting to changes made outside the application | DEC-5 |
| How interactive rebase is driven without a terminal editor | DEC-6 |
| Operations already in progress when a repository is opened | CONF-9 |
| Git hooks | COMMIT-12 |
| Behaviour without a Secret Service | GL-SEC-9 |
| Minimum distribution and Git versions | DEC-1 |
| Phase for items the brief lists but never schedules | `[A]` lines in §24 |
| Dashboard favourites and groups appear in Phase 1 UI but are built in Phase 6 | §24, Phase 1 |
| "Graph filters" (Phase 3) versus "advanced graph filtering" (Phase 6) | §24, Phase 3 |
| Meaning of "commit type" | GRAPH-14 |
| Measurable performance targets | PERF-11 |
| Depth of submodule and LFS support | REPO scope note |
| Webview hardening and untrusted repository configuration | SEC-17, SEC-19 |
| How tests avoid the developer's own repositories and Git config | TEST-1 |

---

## 29. Open Questions for the Product Owner

Answered:

- Q1. Name: GitMamoru (OV-14). Application identifier `io.github.alexmamoru.GitMamoru`
  (2026-12-14). Icon: a Git branch inside a shield, source `assets/icon.svg`
  (2026-12-14).
- Q2. English and Russian, plus languages added by file (I18N).
- Q3. No telemetry (OV-15).
- Q4. Open source, GPL-3.0-or-later (OV-14).
- Q6. Submodules and LFS: detection and display only (§5 scope note).
- Q7. PAT is enough; no OAuth in the initial release (DEC-4).
- Q8. Performance targets in PERF-11 confirmed (2026-12-14).
- Q9. Minimum platforms in DEC-1 confirmed (2026-12-14).
- Q10. All REF-10 features are in scope (2026-12-14): Undo/Redo and patches in Phase 5,
  terminal and file editing in Phase 6.
- Q11. Hosting and CI: GitHub, account `alexmamoru`, GitHub Actions (2026-12-14).
- Q12. Proactive conflict detection is in scope, Phase 5 (CONF-10, 2026-12-14).

Open:

- Q5. Which self-hosted GitLab instance and which test accounts can be used in Phase 7,
  and what is the oldest GitLab version that must be supported? Deferred by the owner:
  ask again at the start of Phase 7.

---

## 30. Change Log of This File

- 2026-12-14: Created from the original product brief. Added requirement IDs, the
  priority order, the items marked `[A]`, phase-to-requirement mapping, and §27–§29.
- 2026-12-14: Owner decisions recorded: name GitMamoru, open source, English + Russian
  with file-based extra languages (I18N), PAT only (no OAuth). Added the layout
  reference from the owner's screenshots (§4.5) and Q10.
- 2026-12-14: Owner decisions: submodules and LFS detection only, GPL-3.0-or-later, no
  telemetry.
- 2026-12-14: GRAPH-12a, how graph filters behave (Phase 3, pending review).
- 2026-12-14: Owner decisions: Ukrainian interface language; PERF-11 and DEC-1 confirmed;
  REF-10 features added (COMMIT-13, UNDO-1..4, TERM-1..3, EDIT-1..3); GitHub hosting.
- 2026-12-15: Owner decision: Git over HTTPS uses a connected GitLab account's token
  (GL-SEC-6 changed).
- 2026-12-15: Owner decision: agents in worktrees (AGENT-1..6) in Phase 6; OV-1 and
  REF-9 changed accordingly (no built-in AI; the user's own agent programs can be run).
- 2026-12-16: Owner decisions for Phase 9: release as 1.0.0; package Maintainer "Dubyna
  Mamoru <alexmamoru@users.noreply.github.com>"; no updater yet (version and a link to
  the releases); Flatpak later.
- 2026-12-16: Owner decisions: no AppImage, the DEB is the only package (PKG-1, DEC-8);
  other products are not named in the application or its documentation (OV-13).
- 2026-12-16: Owner decision: for long histories, Git's commit-graph cache is written
  in the background when it is missing (PERF-11), with a setting to turn it off.
- 2026-12-16: Owner decision: the user's own agent writes commit messages, merge
  requests and explanations of changes, and resolves conflicts (AIW-1..7); OV-1 and REF-9 changed accordingly.
- 2026-12-15: Owner decision: macOS support as Phase 10 (MAC-1..6), after the Linux
  release; OV-12 changed from "Linux only" to "Linux first". Provider integrations move
  to Phase 11.
- 2026-12-16: Owner decision: Phase 11 is GitHub (with Enterprise Server) and Bitbucket
  Cloud, same features as GitLab, token sign-in (PRV-1..7); Phase 10 waits for a Mac.
- 2026-12-16: Owner decision: hourly check for new versions with messages under a bell,
  DEB download and a link to the release (SET-11, DEC-8, OV-15 changed).
- 2026-12-17: Owner decision: Phase 12 is profiles (PROF-1..7); REF-9 changed accordingly.
- 2026-12-17: Owner decision: the dashboard in sections with actions on several
  repositories (DASH-8); a new version is also told by a notice that stays (SET-11).
- 2026-12-17: New versions are looked for every ten minutes instead of every hour (SET-11).
- 2026-12-17: Owner decision: repositories are read when their tab is first shown, not all
  at the start (TABS-7).
- 2026-12-17: Owner decision: Phase 10 starts without a Mac at hand: macOS 13 or later,
  built and tested on GitHub Actions, an unsigned beta first; signing is decided after it.
- 2026-12-17: Owner decision: the macOS beta is published at once, as a pre-release that says it
  was not tried by hand.
- 2026-12-29: Owner decision: an RPM package for Fedora, also downloaded and installed by the
  application itself (PKG-2, SET-11, DEC-1, DEC-8).
