# GitMamoru 1.3.14

A fix for GitLab merge requests.

**Package:** `GitMamoru_1.3.14_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Fixed

- A GitLab merge request could be shown as conflicted, with merging blocked, while GitLab
  itself showed no conflict. GitLab keeps the result of an earlier check until it checks
  again; the application now goes by the current merge status.
- While GitLab is still checking whether a merge request can be merged, the application
  says so and asks again a few times, so the Merge button becomes available once GitLab
  knows.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
