# GitLab, GitHub and Bitbucket

GitMamoru works with projects on GitLab (GitLab.com and self-managed), GitHub
(github.com and GitHub Enterprise Server) and Bitbucket Cloud. Git itself never needs
them: cloning, fetching and pushing go through `git` with your SSH keys or HTTPS as
usual. An account adds the provider's side: merge requests or pull requests, issues, CI
and releases of the repository's project.

## Adding an account

Settings > Integrations, then the provider, then **Add account**. Each account uses a
token that you create on the provider's site; GitMamoru checks it, keeps it in the
desktop's Secret Service (GNOME Keyring, KWallet) and never shows it again. Without a
Secret Service the token can be kept for the session only; it is never written to a
file.

| Provider | Token | What it needs |
| --- | --- | --- |
| GitLab | Personal access token (User settings > Access tokens) | Scopes `api` and `read_user`. `read_api` only lets you browse. |
| GitHub, GitHub Enterprise Server | Personal access token, classic (Settings > Developer settings) or fine-grained | Classic: `repo`, `workflow`, `read:org`. Fine-grained: access to the repositories with Contents, Pull requests, Issues and Actions (read and write) and Metadata (read). |
| Bitbucket Cloud | Atlassian API token with scopes (id.atlassian.com > Security > API tokens), and the account's e-mail | `read:user`, `read:workspace`, `read:repository`, `write:repository`, `read:pullrequest`, `write:pullrequest`, `read:issue`, `write:issue`, `read:pipeline`, `write:pipeline` (all `:bitbucket`). |

**Generate a token** in the form opens the right page; for GitLab and GitHub the name
and scopes are filled in. The account then shows its state: connected, token refused,
token needed (a session token after a restart) or unreachable, with the token's expiry
and missing scopes where the provider reports them (GitLab, classic GitHub tokens).

## Which repositories are linked

A repository opened in GitMamoru is linked to a project when one of its remotes
(`origin` first) is on the server of a connected account and the account can see the
project there. The remote list then shows the provider's mark, and the project name
appears next to the branch name.

Git over HTTPS to that server uses the account's token when Git asks for a password:
GitLab and GitHub with your user name, Bitbucket with `x-bitbucket-api-token-auth`. SSH
remotes keep using your SSH keys.

## What each provider has

The views are the same for every provider; what a provider does not have is not
offered.

| | GitLab | GitHub | Bitbucket Cloud |
| --- | --- | --- | --- |
| Merge requests / pull requests | `!n`; create, edit, assignees, reviewers, labels, approve and take back, merge (the project's method, squash), close, reopen | `#n`; the same, draft when created; approval cannot be taken back; merge commit, squash or rebase | `#n`; reviewers, draft when created, approve and take back; merge commit, squash or fast-forward; decline (no reopening); no assignees or labels |
| Issues | Labels, assignees, due date, confidential | Labels, assignees | Where the repository's issue tracker is on; one assignee |
| CI | Pipelines: retry, cancel, start manual jobs, job logs | Actions: workflow runs, re-run failed jobs, cancel a run, re-run a job, logs; "Run" starts the workflows of a branch that allow `workflow_dispatch` | Pipelines: run for a branch, stop, step logs |
| Releases | Yes | Yes | No (Bitbucket has none) |
| Groups | Groups and subgroups | Organisations | Workspaces |

## Privacy

GitMamoru talks only to the servers of your accounts and, to look for new versions, to
GitHub (Settings > About turns that off). Git keeps using your own credentials. No
telemetry.
