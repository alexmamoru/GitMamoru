# GitMamoru 1.3.13

Fixes in diffs.

**Package:** `GitMamoru_1.3.13_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Fixed

- In the side-by-side view of a diff, the scrollbar for moving both halves sideways showed
  only while the pointer was over it. It is always visible now.
- The arrows that jump to the previous and next change briefly outline the change they go
  to, so you can see where you are even when the view cannot scroll any further.
- The arrows work the same way with and without the whole file shown. They no longer get
  stuck near the end of a file, and they no longer need an extra press after you scroll
  by hand.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
