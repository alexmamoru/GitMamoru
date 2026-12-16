# GitMamoru 1.1.2

GitHub and Bitbucket Cloud join GitLab: pull requests, issues, CI and releases next to
the commit graph, with the same views for every provider.

**Package:** `GitMamoru_1.1.2_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).
GitLab accounts, tokens and repository links from 1.0.0 are kept.

## New

**GitHub** (github.com and GitHub Enterprise Server)
- Accounts with a personal access token; your repositories and organisations; cloning.
- Pull requests: create (also as a draft), edit, reviewers, labels, approve, merge with a
  merge commit, squash or rebase, close and reopen.
- Issues, releases, and Actions: workflow runs, jobs and logs, start, re-run, cancel.

**Bitbucket Cloud**
- Accounts with an Atlassian API token and the account's e-mail; workspaces; cloning.
- Pull requests: create, edit, reviewers, approve, merge with a merge commit, squash or
  fast-forward, decline.
- Pipelines: run, stop, step logs; issues where the repository's tracker is on.

**New versions**
- A bell in the tab strip tells about new versions of GitMamoru, looked for every hour.
  Download the package from the message (its checksum is verified), install it, or open
  the release page. Settings > About turns the check off.

**Everywhere**
- The interface uses each provider's words and shows its mark; what a provider does not
  have is not offered. See
  [accounts, tokens and what each provider has](https://github.com/alexmamoru/GitMamoru/blob/main/docs/hosting.md).
- Known access tokens are masked in every message, not only inside URLs.

## Known limits

- The GitHub and Bitbucket integrations are new. Their automated tests run against
  stand-in servers, so please report anything that differs on your server.
- GitHub cannot take back an approval; Bitbucket cannot reopen a declined pull request or
  re-run a pipeline through its API.
- Bitbucket Data Center is not supported.
- Coming from 1.0.0, install this package by hand; 1.0.0 cannot look for new versions.
