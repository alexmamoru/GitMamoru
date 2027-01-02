# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The Orca plugin 0.3.5 keeps the icons of files in one script instead of 674
  pictures.

## [1.3.27] — 2027-01-02

### Removed

- The Agents view of the left panel, with its sessions and Settings > Agents:
  worktrees are in the list of branches, and an agent can be started in the
  terminal of a tab. Agent writing (commit messages, merge requests,
  explanations, conflicts) stays.

### Changed

- The tab of the Orca plugin is called "Git" when it is opened from the status
  bar or the command palette. Orca itself names those made with "+".
- The Orca plugin has thin scrollbars without arrows, as in the window.

### Fixed

- The empty file of an Orca tab made with "+" was often listed by Git as a new
  file, so its tab was green and marked "U".

## [1.3.26] — 2027-01-02

### Added

- The Orca plugin works without GitMamoru installed (Linux, x86-64): its tab
  offers to download the program it needs, about 10 MB, and checks it before
  it runs. An installed GitMamoru is used first.

### Fixed

- The Orca plugin's tab could show "Loading" for seconds: Orca lets a page that
  sends many requests wait, so they now go in groups. A repository is no longer
  read twice when its tab opens.
- A tab of the Orca plugin made with "+" could show the repository of another
  workspace, for example after an update of the plugin. It now finds out where
  it is from its own file and remembers it.
- Short Git commands are noticed as soon as they end, no longer up to 25 ms
  later, so repositories open and refresh faster, in the window too.
- Conflicts in files with Windows line ends were not recognised in the conflict
  editor. Such files keep their line ends when they are saved.
- When there was nothing to stash, an operation with "stash automatically"
  could apply an older stash of yours afterwards.
- Rewording a commit works whatever the rebase settings of Git are.
- "Force push" after a refused push replaces only the commits you have seen: it
  is refused when somebody pushed again meanwhile.
- Staging single lines at the end of a file without a final newline could
  produce a wrong patch.
- Worktrees are shown with Git older than 2.36 too, and a commit message in
  another encoding no longer keeps a repository from opening.
- Renaming and removing remotes did not work with Git older than 2.35, for
  example on Ubuntu 22.04.
- Staging and committing no longer wait for a fetch or push to end.
- In repositories with many worktrees, everything else no longer waits for
  counting their changes, which is also faster.
- Typing in the result of a conflict was slow in files with thousands of lines.
- The commit graph of repositories with many parallel branches loads faster in
  Orca; lists of thousands of files or branches react faster to clicks.
- Refreshing a repository in which nothing changed no longer reads an open
  diff or annotated file again.
- With a full disk, saving in the editor could leave only a part of a file. A
  file now keeps its old content until the new one is written completely.
- Undoing a step that changes the branch could do half of it when Git refused
  to switch.
- Files that became a link, file names with tabs or quotes, and the Git setting
  `diff.suppressBlankEmpty` no longer break diffs and staging parts of a file.
- A damaged file with the settings no longer makes GitMamoru unusable: it is
  kept under another name and a new one is started.
- In a conflict, a heading underlined with exactly seven "=" was taken for the
  line between the two sides, and lines could get lost. Choosing a side no
  longer adds a newline to a file that ends without one.
- A pull that stops on conflicts, or that cannot only fast-forward, says so
  instead of showing an unknown error of Git.
- A tag that was moved on the remote no longer makes a fetch look failed: the
  branches have come, and the message says which tags differ.
- Clear messages when there is nothing to commit and when a branch is checked
  out in another worktree; after deleting a branch or pushing a tag on a remote
  the message says that, not "Pushed".
- Messages no longer cover an open menu.
- Changing the message of an older commit could fail or stop half-way when it
  was a merge or the first commit. It no longer touches the files, what is
  staged stays staged, and it works when merges follow the commit too.
- When Git refuses a stash, a cherry-pick of several commits or the checkout of
  a remote branch, nothing is left half done. A cherry-pick without a commit
  that meets conflicts is taken back when it could not be continued.
- "Open repository", "Browse…" and the choice of an SSH key did nothing in the
  Orca plugin but say that the server does not have this feature. It has a
  folder picker of its own now.
- In the Orca plugin, patches are saved in the downloads folder; they could not
  be saved there before.
- A terminal is no longer opened in the home folder when the repository's
  folder is gone.
- "Create release from tag" is not offered for Bitbucket, which has none, and
  several commits with a merge among them cannot be cherry-picked, which always
  failed. A link that cannot be opened in the browser says so.

### Security

- The agent that writes commit messages and other texts now runs in an empty
  folder. In the repository's folder it followed the settings of the
  repository, which could run any program. Instructions for it that are only in
  files of the repository belong in Settings > Agent writing now.
- With Git versions of 2024 and older, a crafted address of a remote could make
  Git send the token of a connected account to another server.
- Tokens are not sent along when a server redirects to another one.
- The Orca plugin does not write through symbolic links of a repository.
- On Fedora, the update that was checked is the one that gets installed, even
  if the file is replaced while the password is asked.
- Files of agent sessions are in a folder that other users cannot prepare.
- Annotate no longer runs the text converters that a repository sets up.
- Files inside `.git` cannot be changed or deleted as files of the repository,
  also not through a link.

### Removed

- The Orca plugin no longer closes and opens Orca's sidebars: this could come
  seconds after changing tabs.

## [1.3.25] — 2027-01-01

### Added

- Experimental: a plugin that shows GitMamoru in a tab of Orca, see
  `orca-plugin/README.md`. `gitmamoru --bridge` runs the application without a
  window for it. In a workspace that is a folder of repositories it asks which
  of them to open and remembers the choice; it is in the "+" menu of Orca's
  tabs, and hides Orca's sidebars while it is in front.

## [1.3.23] — 2027-01-01

### Fixed

- A right click on places without a menu of their own, such as the column
  headers of the graph, opened the web view's menu with Back, Forward and
  Reload. That menu now appears only where it helps to copy and paste: in text
  fields, on selected text and in the terminal.
- A merge request from a branch with commits that were not pushed was offered
  without a push, from the older state on the remote. The menus now offer to
  push the branch first, and the form of a new merge request warns about such
  commits and has a button to push them.

## [1.3.21] — 2026-12-31

### Fixed

- The menu of a remote branch in the left panel had no merge request item. On
  `origin/develop` it now offers to start a merge request to `develop` from the
  checked-out branch, and to push that branch first when it is not on the
  remote, as the graph already did.

## [1.3.20] — 2026-12-30

### Added

- Annotate in a diff shows, left of the line numbers, the date and the author of
  the last change of every line, in a colour for each author. It works for
  uncommitted, staged and committed changes, comparisons and merge requests, in
  both layouts. A click on an annotation offers the commit: its change of the
  file, its place in the graph, its SHA.

## [1.3.19] — 2026-12-29

### Added

- File lists show an icon for the kind of each file, by its name or extension,
  and a plain page for unknown kinds. Settings > Appearance turns them off.
- The changed files of a merge request can be shown as a folder tree, and their
  list can be made wider or narrower.

### Fixed

- A Git repository inside the working tree was listed without its name.

## [1.3.17] — 2026-12-29

### Added

- An RPM package for Fedora 44 and newer. There the application downloads the
  RPM of a new version and installs it with dnf after asking for the
  administrator's password.

## [1.3.16] — 2026-12-29

### Fixed

- Squashing, fixing up or rewording commits whose messages start with `#`
  (such as a task number) no longer stops with "empty commit message": the
  lines are kept as message text, not dropped as comments. Continuing a
  cherry-pick, revert, merge or rebase after a conflict keeps them too.

## [1.3.15] — 2026-12-28

### Added

- An interface scale in Settings > Appearance (80 % to 160 %) that makes the
  text, panels and menus of the whole window larger or smaller.

### Changed

- The interface font is bundled, so text looks the same on every system, with
  real medium and semibold weights instead of a heavier or synthesized bold.
- More contrast in the light theme: darker text and borders.

## [1.3.14] — 2026-12-28

### Fixed

- A GitLab merge request is no longer shown as conflicted, with merging
  blocked, from an outdated check. While GitLab is still checking whether it
  can be merged, the application says so and asks again until it knows.

## [1.3.13] — 2026-12-25

### Fixed

- The sideways scrollbar of a side-by-side diff is always visible, not only
  while the pointer is over it.
- The previous and next change arrows briefly outline the change they go to,
  behave the same with and without the whole file shown, and no longer need
  extra presses near the end of a file or after scrolling by hand.

## [1.3.12] — 2026-12-23

### Fixed

- The sideways scrollbar of a side-by-side diff was not shown; it is visible now.

## [1.3.11] — 2026-12-23

### Fixed

- The previous and next change arrows now scroll to individual change blocks
  when viewing the whole file in a diff.

## [1.3.10] — 2026-12-23

### Fixed

- Merging a branch into the checked-out branch from the context menu creates
  a merge commit even when Git could fast-forward. The separate Fast-forward
  action still moves the branch without creating a commit.

## [1.3.9] — 2026-12-21

### Fixed

- In a diff, the number and code of a changed line stood a little to the right of the
  unchanged lines around it; they line up now.

## [1.3.8] — 2026-12-20

### Added

- An SVG shown as a text diff can be switched to a preview of the picture, before and after.

### Fixed

- Pictures (PNG, JPEG, GIF, WebP, BMP, ICO) showed as garbled text when the repository's
  attributes made Git diff them as text; they are shown as images now.

## [1.3.7] — 2026-12-19

### Added

- The menu of a folder in the changes copies the folder's path or its name, as the menu of
  a file does.

## [1.3.6] — 2026-12-18

### Added

- Resting the pointer on a commit's node in the graph shows its author and e-mail.

### Changed

- Buttons, menu items, rows and other clickable elements show the hand pointer.

### Fixed

- The line from uncommitted changes to the checked-out commit was solid until that commit
  was scrolled into view, when it lay far down the history; it is dashed at once now.

## [1.3.5] — 2026-12-17

### Added

- "Highlight branch" in the menu of a commit: the branch's commits and lines stand out, the
  rest fades. Badges show where it was created from and where it was merged; a bar over the
  graph lists those branches and goes to the merges. Escape takes the highlight off.

### Changed

- Commits left out by a filter are dull instead of see-through: lines no longer show through
  the pictures of their authors.

## [1.3.4] — 2026-12-17

### Added

- A menu for folders in the tree of changed files: stage or unstage, discard, ignore,
  stash, save as a patch, open in the file manager.
- The repository's information page has a close button, and Escape goes back to the graph.

### Fixed

- The reason why a commit failed, such as the output of a Git hook, was squeezed into one
  cut line under the commit message. It is shown in full.
- When the agent that writes messages fails, the application says so instead of "An
  internal error".
- In the light theme the commit graph had a black band at its right edge.
- In a narrow window the columns of the graph lay over the panel beside it. Now the hash,
  date and author give way to the messages, and the commit form leaves room for the files.
- A folder that Git ignores and that appears while its repository is open, such as
  `node_modules/`, is no longer watched; installing packages caused needless refreshes.
- The repository's information page had a leftover "Phase 4" note about remotes. Remotes
  are added, edited and removed there now, as in the left panel.

## [1.3.2] — 2026-12-17 (Phase 10, macOS beta)

### Added

- A beta for macOS 13 and later (Apple Silicon and Intel), not signed and not tried by
  hand: Git from Homebrew or Apple's tools, tokens in the Keychain, installed browsers, Cmd
  shortcuts and the application menu.

## [1.2.7] — 2026-12-17

### Added

- Settings > Appearance: tabs that do not fit can go on further lines instead of scrolling.
- Search (Ctrl+F) in diffs, also of commits, comparisons, file history and merge requests,
  and in blame: matches are marked and counted; Enter, F3 and Shift+F3 step through them.
  A search that finds nothing among the shown changes offers the whole file.

### Changed

- A repository is read when its tab is first shown, not at the start: many open tabs no
  longer slow the start down. Background fetches run for the tab in front; changes in
  another tab are read when you switch to it.
- New versions are looked for every ten minutes instead of every hour, and soon after the
  computer wakes up.

### Fixed

- With many tabs, a scroll bar lay over them and took most clicks. It is gone: the mouse
  wheel and arrows at the ends scroll the tabs, a shade shows that there are more, and
  the active one is brought into sight.
- The message about a "long history" no longer appears for a short one that loaded slowly.
- Background fetches over HTTPS use the connected GitLab, GitHub or Bitbucket account. They
  failed with "Authentication failed" although a fetch by hand worked.
- The search panel of the editor is readable in both themes and translated; its buttons
  and text were light on white.
- Ctrl+F and F3 search the edited file wherever the focus is, not only inside the text.
- Side by side, unchanged lines on the right had the line numbers of the old file.

## [1.2.2] — 2026-12-17

### Fixed

- Files moved outside Git (in an editor, a file manager or by an agent) are shown as moved
  at once, instead of as deleted in one folder and new in the other until they are staged.
- Stage, unstage, discard, stash and "create patch" take a moved file whole. Before, only
  the new file was taken, and the deletion of the old one stayed behind.
- The diff of a moved file shows what changed in it, not the whole file as new.
- Discarding a new file that another program announced with `git add -N` deletes it,
  instead of leaving it empty.

## [1.2.1] — 2026-12-17

### Added

- The list of repositories has foldable sections: open, favourites, groups, recent and all.
  Each line shows the owner, branch, commits ahead and behind, and the numbers of
  modified, new and deleted files.
- Choose repositories with checkboxes, or take a whole section, to fetch, pull, open or
  close them, mark them, or move them to a group or profile. One message at the end names
  what was not done and why.
- "Uncommitted changes" above the list turns the counting of files off for slow disks.

### Changed

- A new version of GitMamoru is told by a notice with the download and the release page,
  which stays until you close it. It is shown once per version; the message remains under
  the bell.
- After the installation GitMamoru offers to restart into the new version, and asks first
  if a terminal, an agent or a task is running.
- Only the unfolded sections of the list are read, so long lists open faster.

## [1.2.0] — 2026-12-17 (Phase 12)

### Added

- Profiles: each has its own tabs, list of repositories, favourites, groups and provider
  accounts, and may have its own commit author and SSH key. Switch at the end of the tab
  strip, manage them in Settings > Profiles. Terminals and agents of the profile you leave
  keep running. See `docs/profiles.md`.
- "Move to profile" in the menu of a repository on the start page.

### Changed

- Everything from earlier versions is in the first profile, "Main". The database cannot be
  opened by 1.1.2 and earlier afterwards.
- A repository closed and opened again within a minute of its last background fetch is not
  fetched again at once.

## [1.1.2] — 2026-12-16 (Phase 11)

### Added

- GitHub (github.com and GitHub Enterprise Server): accounts with a personal access
  token, repositories and organisations, cloning, pull requests (create, edit, review,
  approve, merge with the chosen method, close, reopen), issues, Actions (workflow runs,
  jobs, logs, start, re-run, cancel) and releases.
- Bitbucket Cloud: accounts with an Atlassian API token and e-mail, workspaces and
  repositories, cloning, pull requests (create, edit, approve, merge with the chosen
  strategy, decline), issues where the tracker is on, Pipelines (run, stop, step logs).
- `docs/hosting.md`: accounts, tokens and what each provider has.
- New versions: GitMamoru looks for a newer release at the start and every hour (Settings >
  About turns it off) and tells about it under a bell in the tab strip. A message has the
  DEB download, checked against the checksum GitHub publishes and then opened in the
  system's package installer, and a link to the release page.

### Changed

- One model for every hosting provider: accounts, projects, merge requests, issues, CI
  and releases go through `hosting_*` commands that pick the account's provider.
  GitLab works as before; its accounts, tokens and
  repository links are kept.
- Settings > Integrations lists the providers that work, without the "Planned" list.
- Messages and links name the provider ("Open on GitLab"); API errors say which
  provider answered.
- Versions after 1.0 are `<major>.<minor>.<build>`; Phase 11 builds are 1.1.x.
- Known access tokens (GitLab, GitHub, Atlassian) are masked in any message or log,
  not only inside URLs.

## [1.0.0] — 2026-12-16 (Phase 9, first release)

### Added

- Settings > About: the version and commit, a link to the releases page, how to update,
  the licence. Installation, update and uninstall instructions in docs/install.md.

### Changed

- DEB package: depends on git 2.34 or newer, has a Maintainer, a homepage and a long
  description, section vcs, and icons from 16 to 512 pixels in the standard folders.
  Installation is checked in clean Ubuntu 22.04 / 24.04, Debian 12 and Linux Mint 21 / 22
  containers by `scripts/check-install.sh`.

### Fixed

- Dates are written in numbers only in the system's format ("07.12.2026, 07:43"): month
  names came in the system's language instead of the interface's.
- Graph labels: a local branch and a remote branch of the same name at the same commit
  are one label (computer and cloud icons) also without an upstream, as in the
  reference (branches pushed without -u showed twice).

## [0.8.1] — 2026-12-16 (Phase 8, approved)

### Added

- Long histories: when the first page of the graph is slow and Git's commit-graph cache
  is missing, it is written in the background (as git gc does), so the next opening is
  fast: on 1.3 million commits the first rows came in 0.24 s instead of 5 s. Settings >
  Commit graph > Long histories turns it off.
- Conflict resolution: "»" (take this side) and "×" (leave it out; with
  nothing chosen, the other side is taken) at the right edge of each conflict in panes
  A and B; a strip beside the output marks every conflict where it is in the file
  (purple unresolved, green resolved, the current one framed), a click goes to it.

### Fixed

- The message Git prepared for a merge, cherry-pick or revert leaves the commit form
  with its operation (committed, aborted), and the next operation's message replaces
  it; a message the user changed is kept.
- The list of conflicted files in the right panel had almost no height during a merge;
  it now gets a share like the other lists.
- During a rebase the conflict notice and view name the rebased branch, not "HEAD".
- "Commit & push" is not offered during a rebase, cherry-pick or revert (pushing there
  would send unfinished work); "push after committing" waits for the operation too.
- A bare repository's Pull button fetches (there is no working tree to pull into).
- After Continue or Skip, a finished operation says so ("Rebase finished.").
- Conflict output: an unresolved conflict is shown as the common ancestor's lines (as
  in the reference, found with `git merge-file --diff3`) instead of Git's markers;
  saving it unresolved still writes the markers, after asking. Conflict marker lines no
  longer break the syntax colours (in PHP `<<<` started a heredoc).
- Error details from the writing agent are redacted like Git's (credentials in URLs).

## [0.7.30] — 2026-12-16 (Phase 7, approved)

### Added

- Dates and times are written as on the rest of the desktop (the system's LC_TIME, e.g.
  16.12.2026, 14:55), whatever the interface language; relative times ("3 hours ago")
  stay in the interface language.
- Conflict resolution: once the output is edited (by hand or by the agent), each changed
  line shows where it comes from: A or B as it was, A or B changed (a pencil next to
  the letter, the new words highlighted in the line, and on hover the line as it was
  and as it is), in both sides, new, or still in conflict, with a legend; resolutions
  can be checked line by line.
- Conflict resolution: "Resolve with agent" (as the reference's "Auto-resolve with AI"):
  your agent gets each conflict with the lines around it, both sides and the base, and
  its resolutions fill the output, to check and save; Settings > Agent writing has a
  Conflict resolution section with its own instructions and phrases.
- Conflict resolution: a strip between panes A and B draws each conflict as a band from
  its place in A to its place in B, following both panes as they scroll
  in the colours of the A and B backgrounds (a click goes to it); where a side's part was removed, the band
  narrows to a line, also drawn in that pane.
- Conflict resolution: the A, B and Output panes scroll together on matching lines,
  as in the reference; inside a conflict each pane moves through its own part, and a
  side whose part was removed waits at that place.
- Conflict resolution: single lines of a conflict can be taken ("+" on a line of pane A or
  B, as the reference's "Take this line"), in the order chosen; on a side taken whole,
  the button leaves that one line out.
- Conflict resolution: syntax colours in the A, B and Output panes (Settings > Diff >
  syntax), whole sides highlighted at once so block comments keep their colours; the
  view opens on the first conflict.
- Agent writing: the commit title is asked for within 72 characters with a description
  after it; an answer on one long line is split, its first sentence (or words) becoming
  the title and the whole line the description.
- Writing with your own agent (AIW-1..6): the ✦ button of the commit form writes the
  summary and description from the staged changes, "Write with agent" fills a new merge
  request, "Explain changes" in the commit details explains a commit. Settings > Agent
  writing: the agent command (default `claude -p`; the request goes to its standard
  input), global instructions and instructions per kind with ready-made phrases. Images,
  binary files and files with many changed lines (400 by default) reach the agent by
  name only, without their content.
- Settings > Browser: links open in the system default browser, one of the installed
  browsers (found from their desktop entries) or a command of one's own ({url} is
  replaced by the address); a test page checks the choice.
- "Commit & push" next to the commit button (Ctrl+Shift+Enter): commits, then pushes
  the branch; hidden when "Push after committing" is on.
- Task trackers in Settings: each field has a label and an explanation with an example
  below it, and the link takes the full width; a tracker just added shows no error.
- A "Copy link" button (icon and text) next to "Open on GitLab" in merge requests, issues, pipelines
  and releases.
- The changes of a merge request are shown as GitLab shows them by default,
  "<target> (HEAD)": the merge result against the target branch, so changes the target
  already has through other merges are left out. "<target> (base)" shows everything
  since the merge base, as before.
- Settings > Task trackers: a regular expression finds task numbers in commit titles
  and branch names, a link template with {id} makes the address. Links show in the
  commit details and form, and as "Open task #123456 in Jira" in the menus of commits
  and branches; a test line shows what a sample gives.
- GitLab releases: the Releases section of the left panel and the release in the
  centre (tag, commit, notes, assets); new release from an existing or a new tag, also
  from a tag's menu.
- GitLab CI/CD: the Pipelines section of the left panel (current branch or all, run a
  pipeline) and the pipeline in the centre: jobs by stage, readable job logs, retry,
  cancel and run manual jobs; running pipelines refresh themselves.
- GitLab issues: the Issues section of the left panel (filters, search, new issue) and
  the issue in the centre with its comments; create, edit, assign, label, comment,
  close and reopen.
- Settings > Appearance: colours of the dark theme, Contrast (the original) or Soft
  (greyer, calmer text, toned-down accents, status, syntax and graph lane colours).
- A divider between the unstaged and staged files shares their height as dragged
  (kept in the settings; a double click shares it equally).
- Before a cherry-pick (one commit or several) a bar asks, as in the reference, whether
  to commit the picked changes at once (Yes), leave them unstaged (No) or not pick
  (Cancel).
- Choosing a branch (its label in the graph or the left panel) keeps the commits of its
  line bright and fades the text of the others (the graph and labels stay as they are),
  as in the reference; choosing a commit ends it.
- Branches with an open merge request show its mark on graph labels (its number and
  target in the tip); the commit details and the toolbar link to the merge requests of
  the branch, with the target branch when there are several.
- Merge requests are created and managed from the app: new merge request (also from
  commit and branch menus, with push), edit, assignees, reviewers, labels, draft,
  approve, merge, close and reopen; blocked actions say why.
- Merge requests of the linked GitLab project in the left panel (state and "whose"
  filters, search) and in the centre: branches, author, pipeline, approvals, reviewers,
  labels, description, commits and changes with local diffs.
- "Pull" in the menu of a local branch opens its modes: fast-forward if possible,
  fast-forward only, rebase. A branch that is not checked out can be pulled too, by
  fast-forward only (rebase is unavailable there).
- Local branch labels in the graph show a computer, as in the left panel.
- Commit authors' pictures from GitLab (by e-mail) in the graph and the commit details
  when the repository is linked to a connected GitLab account; the identicon until then.
- "Drop commit", "Move commit up" and "Move commit down" in the commit menu.
- Commits chosen with Ctrl or Shift are highlighted in the graph column too.
- Other worktrees with uncommitted changes get a row in the graph above their HEAD
  ("// WIP ✎3 +7 on branch", dotted line) with "Open Worktree"; selecting it shows the
  worktree in the right panel.
- Worktrees look as in the reference: tree icons in labels, the left panel and agent
  cards; a lock for locked worktrees, a dot for changes, a ⋮ menu on hover and an
  in-app "Working directory" tip; detached worktrees are named by their folder.
- GitLab accounts (GitLab.com and self-hosted) in Settings > GitLab: personal access
  token checked against the instance and kept in the Secret Service; account state, token
  expiry and scopes.
- Several commits chosen with Ctrl or Shift in the graph: their list and, for an unbroken
  range (with the uncommitted changes when it ends at HEAD), their changes together;
  squash, drop, cherry-pick and copy their ids from the menu.
- Repositories are linked to their GitLab project through their remotes: the project in
  the toolbar, GitLab marks and project avatars on remotes and graph labels.
- Clone from GitLab: your projects with search, groups and subgroups, project details
  and members, branch list; GitLab avatars for accounts, projects and people.
- Commit options in the commit form: push after committing, skip Git hooks
  (`--no-verify`, for the session only).
- "Exit settings" (and Escape) returns to the view the settings were opened from.
- Fetch, pull and push over HTTPS to a server with a connected GitLab account use that
  account: no user name or password prompt.

### Fixed

- Left panel: a section resized by its edge keeps that height (it was taken back at
  once when the other sections could not shrink, so the edge seemed stuck); when the
  sections do not fit, the panel scrolls. The edge is easier to grab.
- Branch and label menus are oriented so a local branch behind the
  checked-out one offers "Fast-forward <branch> to <current>" and "Merge <current> into
  <branch>" (the branch moves without a checkout); a merge request is started from the
  checked-out branch into the branch clicked ("to prod from feature").
- A merge whose other parent is a stash's commit joins the stash's line: the line is
  dotted down to the merge and solid from there, with no extra
  bend into the commit.
- The branch menu of the left panel offers fast-forward, merge and rebase only when
  they can change something, as the commit menu does.
- The code in diffs can be selected and copied: one line per line, without line numbers
  or signs; side by side, from the column where the selection starts.
- Changes stashed around a cherry-pick or revert come back as they were: staged ones
  staged (unstaged only when Git cannot restore the index).
- The commit menu offers only what can work: drop, move, edit message and interactive
  rebase for the checked-out branch's own commits; fast-forward only when the branch is
  behind the commit; merge and rebase not onto a commit the branch already has. The
  same for squash and drop of several commits.
- GitLab errors have their own messages: a refused token points to Settings >
  Integrations, "not found" and an unreachable server no longer read like Git or
  folder errors; a short "retry after" from GitLab is waited out once.
- Fewer dotted lines in the graph: the line from uncommitted changes is dotted only down
  to where a merge joins it (solid below, down to HEAD), and the rows
  of other worktrees' changes no longer make the lines of other branches passing them
  dotted.
- Checking out a remote branch whose local namesake exists switches to the local one,
  fast-forwarded to the remote branch when it is only behind (no more "a branch named …
  already exists"); with commits of its own it is kept and the user is told.
- A double click on a branch in the open list of a commit's labels checks it out again
  (a single click no longer closes the list first).
- Squashing several commits gives the result the oldest commit's title and, as the
  description, the titles of all the squashed commits, as in the reference.
- Amend fills in the last commit's message whenever it is on with an empty form (also
  in a restored tab), and amending with no message keeps the last one.
- A diff of uncommitted changes closes, back to the graph, once the file has none left
  on that side (staged or unstaged whole, discarded).
- Side by side, long lines no longer push the right half out of view: both halves stay
  and their code scrolls sideways together (bar under them, Shift+wheel).
- Push from the merge request dialog (and "Push … and start a merge request") pushes
  straight to the project's remote and sets the upstream, instead of opening a push
  dialog hidden beneath it.
- Notices show above open dialogs; a click on them no longer closes the dialog.
- With automatic fetching on, a repository is fetched as soon as its tab opens (and at
  start), not after the first interval.
- Long lines in diffs scroll sideways instead of being cut (unified and side by side);
  the hunk button stays next to the hunk header.
- Shift takes the commits of one line only (the newer commit's first parents): commits
  of other branches in between are left out.
- The Pull modes are also in the menu of branch labels on the graph; a branch that is
  not checked out offers the fast-forward only.
- The line of a merge whose other parent is the checked-out commit is no longer dotted
  when there are uncommitted changes; only the line from them down to HEAD is.
- A commit taken out of a Ctrl choice no longer stays highlighted.

## [0.6.6] — 2026-12-15 (Phase 6, approved)

### Changed

- Commit details as in the reference: the message in a resizable box, edited in place by
  a click (with how many commits the reword rebases), the author with an identicon.
- Remote branches with the same name on the same commit (several remotes with one URL)
  are one label in the graph; a name on different commits keeps its remote, except origin.
- Folders in file trees are headings, as in the reference: no folder icon, a muted name;
  they never take the focus or the selection, and arrow keys move between files only.

### Added

- Agents view: worktree cards with Claude Code (or any configured CLI agent) sessions,
  their state (Thinking / Waiting for input / Done) and terminal; start a session in a new
  worktree with one click.
- Configurable keyboard shortcuts and notification settings.
- Edit working tree files inside the application (syntax colours, search, line endings
  kept, no silent overwrite of changes made on disk).
- Embedded terminal per repository tab (Ctrl+`), with the user's login shell.
- Closing a tab with unfinished work (running task, operation in progress, conflicts)
  always asks and lists what is unfinished.
- Dashboard: favourite repositories and named groups.
- Graph filters by file or folder and by commit type (merges, Conventional Commits).
- Compare branches, tags and commits with each other or with the working tree: commits
  only on each side, changed files, diffs.
- File history (following renames, comparing two versions, opening an old version) and
  blame (working tree or a commit, jump to the change, blame before a commit).
- Branches checked out in another worktree are marked in the graph and the left panel;
  double click opens that worktree.
- Worktree manager: list, create (new or existing branch), open in a new tab, remove
  (never forced), forget missing worktrees.

## [0.5.20] — 2026-12-15 (Phase 5, approved)

Versions: `0.<phase>.<build>`, see DEVELOPMENT.md. Phases 0–4 were approved as 0.4.0
(tag `v0.4.0`), Phase 5 as 0.5.20 (tag `v0.5.20`), Phase 6 as 0.6.6 (tag `v0.6.6`).

### Changed

- New application icon: a Git branch inside a shield.
- Application identifier is now `io.github.alexmamoru.GitMamoru`; data saved under the
  provisional `org.gitmamoru.GitMamoru` is moved on the first start.

### Added

- Undo of a discard: the discarded file contents are kept as Git objects and put back
  with Undo (refused if the files changed since). Undoing a commit puts its message back
  in the commit form.
- Cherry-pick and revert stash uncommitted changes first and put them back afterwards,
  as merge and rebase do; when the operation stops on conflicts the changes come back
  after Continue or Abort.
- Interactive rebase from the commit menu: reorder (drag or Alt+↑/↓), pick, reword, edit,
  squash, fixup and drop the commits after the chosen one; P, R, E, S, F, D set the action.
  A warning when the commits are already on a remote; undoable; stops for edits and
  conflicts are continued as any rebase.
- Stashes are placed by time among the commits of all branches; at the same second
  the commit stays above (an automatic stash is made just before its merge).
- The uncommitted-changes row in the graph shows the summary typed for the next commit.
  Applying or popping a stash, or a merge / rebase whose automatic stash could not be
  put back, fills an empty commit message with the stash's message.
- Undo and Redo (toolbar buttons, Ctrl+Z and Ctrl+Shift+Z / Ctrl+Y outside text fields)
  for commit, amend, checkout, branch create / delete / rename, merge, rebase,
  cherry-pick, revert, reset and message edits. Undoing a commit leaves its changes
  staged; a step is refused when the repository changed since; a push or pull stops
  the history. The history is per repository and kept for the session.
- Proactive conflict detection: a bar warns when the current branch would conflict with
  the merge target (origin/HEAD, origin/main or origin/master, or a chosen branch); it
  can be turned off per repository or in Settings.
- Edit a commit's message from the commit menu (the last commit or an older one on the
  current branch), with a warning when the commit is already pushed.
- Create a patch from the changes in one file or a selection (file menu).
- Setting to delete untracked ".orig" files left by merge tools after a merge.
- Conflict view: clicking anywhere on a conflict's lines in pane A or B toggles that side.
- Conflict view names the sides in words: "main — current branch · 818bb63", "topic —
  branch being merged", "Stash — the saved changes", and a line such as "Merging topic
  into main", instead of Git's marker labels.
- Left panel sections can be resized by dragging their bottom edge (double-click for the
  automatic height); open, folded and heights are remembered across restarts.
- Left panel as in the reference: every section header stays visible; long lists share
  the height and scroll inside, short sections keep their size.
- A commit that a stash was made on continues the stash's lane, as in the reference (the
  dotted line turns into the branch line in the same column).
- Thin 1 px lines join every branch and tag label to its commit, as in the reference.
- Conflict view: after a hand edit unchanged lines keep their A/B highlight and the check
  boxes still work, rewriting only their conflict. While files conflict, the
  uncommitted-changes node is small, as in the reference.
- Graph labels show remote branches without the remote name (the cloud icon says it is
  remote); a local branch and its upstream at the same commit share one label with both
  icons.
- Conflict view: a check box per pane takes that side in every conflict; chosen
  conflicts show a green check; Output marks lines from A and B with their letter and
  colour, in the order they were chosen; unresolved conflicts are purple; Reset.
- The checked-out branch stands out in the graph: a thicker line, a ring around its
  commit, a filled label and a tinted row.
- Stashes show in the graph also when there are no uncommitted changes.
- Stash is unavailable while files have unresolved conflicts (Git refuses), with a clear
  message; deleting any stash reloads the graph.
- Version scheme `0.<phase>.<build>` with `pnpm version:*` scripts; the status bar shows
  the version and the commit of the build.
- Conflicts left by applying a stash (also the automatic one after a merge or rebase) are
  shown like operation conflicts: a notice in the graph and in the changes panel.
- Conflict view as in the reference: the current side (A) and the incoming side (B) as
  whole files with every conflict highlighted and a check box per side, an editable
  Output with line numbers and the chosen or unresolved conflicts highlighted, conflict
  navigation across the three panes. During an operation the changes panel says
  "conflicts detected" with Git's message, lists conflicted files with "Mark all
  resolved" and staged files as "Resolved files", and the commit message is prefilled;
  the graph shows "A file conflict was found…" in place of the uncommitted changes.
- Merge and rebase stash local changes before and restore them after (`--autostash`);
  if they cannot be restored they stay in the stash list and the user is told.
- Commit menu as in the reference: fast-forward, merge into or rebase onto the branch at
  that commit, Checkout submenu, delete the branch or tag, copy branch name, copy links
  to the branch and the commit on GitHub or GitLab, create a patch file from the commit.
- Stashing a file or a selection asks in a bar above the graph, as in the reference.
- Stashes appear in the graph above the commit they were made on, each in its own lane
  with a dotted line to that commit and a box icon; double click applies, right click
  opens the stash menu.
- Merge and rebase from the branch menus; cherry-pick, revert, rebase onto and reset
  (soft, mixed, hard, confirmed) from the commit menu.
- A bar for a merge, rebase, cherry-pick or revert in progress with Resolve, Continue,
  Skip and Abort, and a conflict editor: blocks side by side, use current, incoming or
  both, editable result, take a whole side, mark resolved.
- Tags: create lightweight or annotated tags from a commit, show their details, copy,
  push, delete locally or on a remote.
- Stash: Stash and Pop in the toolbar, a Stashes section with apply, pop and delete,
  stashing one file or a selection with a message; a stash's changes are shown in the
  right panel.
- Hovering the branch label of a commit with several branches or tags ("+N") lists them
  all under it; the list stays while the pointer is on it. Labels on the graph work like
  the refs panel: double click checks out, right click opens the branch or tag menu.
- Repository tabs can be reordered by dragging (the tab follows the pointer), or with
  Ctrl+Shift+PageUp / PageDown; the order is kept for the next start. Every tab shows its
  close button; closing asks first, with "don't ask again" (also in the settings).
- Dragging a divider (panels, commit area, graph columns) no longer selects text.
- Notices appear in the bottom-left corner above the status bar, styled by kind: red
  errors with an icon (stay until dismissed), green success, orange warnings, neutral
  information.
- The window opens maximised.
- Several changed files can be selected with Ctrl+click and Shift+click; the context menu
  then stages, unstages, discards or ignores all of them.
- Hovering a changed file or folder shows a "Stage file" / "Unstage file" button (green
  for staging); discarding is only in the context menu, away from a quick click.
- File context menu in the changes panel: stage or unstage, discard, ignore (file,
  extension or folder, added to `.gitignore`), open, show in folder, copy path or name, delete;
  stash, patch and edit are shown with their phase. Context menus support submenus.
- Changes panel as in the reference: untracked files are listed with the unstaged ones;
  "Unstaged files" and "Staged files" are always shown, fold, share the height and
  scroll separately; the commit message area is resized by dragging; changes are
  marked with icons (pencil, plus, minus) and folders show their counts.
- After a checkout or another change, the graph keeps showing its rows until the new
  rows in view are ready, instead of a blank area.
- Auto-fetch of open repositories (every minute by default, configurable, 0 turns it off)
  and a setting to reopen the last session's tabs.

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
- Opening, cloning (with progress and cancel) and creating repositories.
- Dashboard of known repositories with branch, changes, operation in progress and last
  commit; removing a repository from the list keeps its files.
- Repository tab with HEAD and upstream, remotes (credentials masked), working tree
  status, effective Git configuration and per-repository author identity.
- Automatic refresh when a repository changes outside the application; F5 to refresh.
- Tabs of the last session are reopened at start.
- Settings for the Git executable, the global author identity and the default folder.
- Detection of bare, shallow and linked-worktree repositories, submodules, Git LFS and
  interrupted merges, rebases, cherry-picks, reverts and bisects.

- Commit graph: branches, merges (including octopus merges), tags, remote branches and
  HEAD drawn from the real history, loaded as you scroll; works with hundreds of
  thousands of commits.
- Commit details: message, author, committer, parents and changed files.
- Branch, remote branch and tag lists in the side panel with ahead/behind; clicking one
  shows its commit.
- Graph filters: by branch, and by author, message and date with highlighting,
  next/previous match (F3) and a matching-only list. Ctrl+F searches commit messages.
- Graph settings: full style (author pictures, coloured rows, rounded lines) or compact
  style, picture type, visible columns. All graph columns can be resized by dragging the
  boundary between them.
- Graph zoom with Ctrl+= / Ctrl+− / Ctrl+0.
- A narrow graph column keeps every commit visible against its right edge, with a
  shadow where the graph is cut.
- Smoother scrolling of long graphs; on the NVIDIA driver the WebKit renderer that
  causes freezes is turned off automatically.

- Working tree: stage, unstage and discard files, stage all, unstage all.
- Diff viewer: unified and side-by-side, syntax highlighting, word diff, image diff,
  full file context, navigation between changes with F7.
- Staging of single hunks and lines, without touching the files on disk.
- Commit and amend, with hook output shown.
- Branches: create, check out (also remote branches and tags), rename, delete, set and
  remove the upstream.
- Fetch, pull (merge, fast-forward only or rebase) and push, with progress and cancel.
  A rejected push offers to pull, or to force push safely (`--force-with-lease`).
- Ukrainian interface language.
- Pull and fetch messages name the branch and upstream, and say when nothing changed.
- Escape anywhere in the window closes the diff and shows the graph again (open dialogs and
  menus are closed first).
- File lists can be used with the keyboard: Up and Down open the next file, Home and End,
  Enter, and Left and Right close and open folders.
- The graph shows the checked-out commit: a dashed line runs from the uncommitted changes
  down to it, and its branch label is joined to it by a line.
- Changed files (working tree and commit details) can be shown as a folder tree (default)
  or as full paths. Folders in the tree can be staged, unstaged or discarded at once.
- The arrow next to Pull opens the pull/fetch menu: the radio button sets what the
  toolbar button does (fetch all, or pull fast-forward if possible, fast-forward only,
  rebase) and keeps the menu open; clicking a name runs that operation once. The default
  is fast-forward if possible.
- Remotes: add, edit, rename and remove; delete a branch on the remote.
- Password, passphrase and host-key questions from Git and SSH are asked in a dialog;
  nothing typed there is stored.
- Settings for the pull mode, fetch prune and the default branch of new repositories.

### Removed

- Development fixtures from Phase 1.
