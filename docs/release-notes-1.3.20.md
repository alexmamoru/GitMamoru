# GitMamoru 1.3.20

Annotations in diffs: who changed each line, and when.

**Packages:** `GitMamoru_1.3.20_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint 21+,
`GitMamoru-1.3.20-1.x86_64.rpm` for Fedora 44+. See
[installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Added

- **Annotate** in the toolbar of a diff shows, left of the line numbers, the date and the
  author of the last change of every line, in a colour for each author. Removed lines show
  who wrote them; lines that are not committed yet stay empty.
- It works for uncommitted, staged and committed changes, the history of a file, comparisons
  and merge or pull requests, unified and side by side. The button keeps its state; it is
  also in Settings > Diff.
- Pointing at an annotation shows the commit. A click offers the change of the file in that
  commit, the commit in the graph, and its SHA.
- New files that are not committed and binary files have no annotations, and files larger
  than 4 MiB are not annotated.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
