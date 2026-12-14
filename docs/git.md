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

GitMamoru never stores Git passwords. It does not show password prompts yet (planned
for phase 4), so an operation that would need you to type a password fails with
"Authentication failed". Until then, configure an SSH key or a credential helper.

GitLab API tokens (phase 7) are separate from Git transport credentials.

## What runs when

| Action | Git commands | Changes files? |
| --- | --- | --- |
| Open a repository, refresh, dashboard status | `rev-parse`, `status`, `log -1`, `config --list` | No. Run with `GIT_OPTIONAL_LOCKS=0`, so they never lock the index |
| Clone | `clone --progress` | Creates the destination folder only |
| New repository | `init` | Creates `.git`; existing files are kept |
| Change author identity | `config user.name` / `user.email` | `.git/config` or `~/.gitconfig` |

## Safety

- Commands are started with argument lists, never through a shell.
- Git runs without a terminal and with `GIT_TERMINAL_PROMPT=0`, so it never waits for
  input that nobody can type.
- The `ext::` transport, which runs arbitrary commands, is disabled for clones.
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
