# How GitMamoru uses Git

GitMamoru does not implement Git. Every repository operation runs the `git` executable
installed on the system, so the result is exactly what Git would do in a terminal.

## Which Git

At start GitMamoru uses the executable chosen in **Settings → Git**, or `git` from
`PATH`. Git 2.34 or newer is required. If no usable Git is found, a banner explains the
problem and repository actions are disabled until it is fixed.

## Authentication

GitMamoru uses Git's own authentication:

- **SSH**: your SSH agent and keys (`~/.ssh`).
- **HTTPS**: your Git credential helper (for example `libsecret` or
  `git-credential-manager`).

When Git or SSH needs an answer (username, password, key passphrase, confirmation of
an unknown host key), GitMamoru shows the question in a dialog. Technically, Git and SSH
start the GitMamoru executable as their `askpass` program; it passes the question to the
running window over a private socket (only your user can open it, and each request
carries a random token) and prints your answer for Git. GitMamoru never stores what you
type there and never writes it to a log. To avoid typing a password again, configure an
SSH agent or a credential helper; Git then asks them first.

Cancel in the dialog makes the command fail with "Authentication failed". A question
left unanswered gives up after 5 minutes.

GitLab API tokens (phase 7) are separate from Git transport credentials.

## What runs when

| Action | Git commands | Changes files? |
| --- | --- | --- |
| Open a repository, refresh, dashboard status | `rev-parse`, `status`, `log -1`, `config --list` | No. Run with `GIT_OPTIONAL_LOCKS=0`, so they never lock the index |
| Clone | `clone --progress` | Creates the destination folder only |
| New repository | `init` | Creates `.git`; existing files are kept |
| Change author identity | `config user.name` / `user.email` | `.git/config` or `~/.gitconfig` |
| Stage, unstage | `add -A`, `restore --staged`, `reset -q` for unstage all (`rm --cached` before the first commit) | Index only |
| Stage lines or hunks | `diff`, then `apply --cached [--reverse] --check` and `apply --cached` | Index only |
| Discard | `restore --worktree` (tracked), `clean -f` (untracked) | Working files, after confirmation |
| Commit, amend | `commit -F -` [`--amend`] | Creates a commit; hooks run |
| Branches | `switch [-c]`, `branch -m`, `branch -d` / `-D`, `branch --set-upstream-to` | Refs; checkout updates files but never overwrites local changes |
| Fetch | `fetch --tags [--prune] <remote>` or `--all` | Remote-tracking refs |
| Pull | `pull --no-rebase --no-edit`, `--ff-only` or `--rebase` | Current branch and files |
| Push | `push [--set-upstream] [--force-with-lease] <remote> <branch>:<branch>` | The remote |
| Remotes | `remote add`, `set-url [--push]`, `rename`, `remove` | `.git/config` |

## Safety

- Commands are started with argument lists, never through a shell.
- Git runs without a terminal and with `GIT_TERMINAL_PROMPT=0`, so it never waits for
  input that nobody can type.
- The `ext::` transport, which runs arbitrary commands, is disabled for clone, fetch,
  pull and push.
- A force push always uses `--force-with-lease`: it fails if the remote branch moved
  since your last fetch, so commits you have not seen are never overwritten.
- Passwords and tokens in remote URLs and error messages are masked before they are
  shown, e.g. `https://user:***@host/repo.git`.
- Cancelling a clone asks Git to stop and to remove the partial folder, as Ctrl+C does
  in a terminal.
- GitMamoru respects Git's `safe.directory` check and never bypasses it.
- Opening a repository runs `git status`. Like in a terminal, Git then honours the
  repository's configuration, including settings such as `core.fsmonitor` that start
  programs. Open repositories from sources you trust.

## Changes made elsewhere

While a repository is open, GitMamoru watches its folders and refreshes after changes
made by other programs (terminal, editor). Folders excluded by `.gitignore` are not
watched. In very large repositories only the first 20 000 folders are watched; the
repository tab then says so, and F5 refreshes by hand. Returning to the window also
refreshes the current repository.
