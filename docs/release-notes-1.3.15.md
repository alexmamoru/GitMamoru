# GitMamoru 1.3.15

An interface scale, a bundled font and a clearer light theme.

**Package:** `GitMamoru_1.3.15_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Added

- **Interface scale** in Settings > Appearance, from 80 % to 160 %. It makes the text,
  panels, menus and dialogs of the whole window larger or smaller, and is kept between
  starts. The commit graph keeps its own zoom (Ctrl and + or −) on top of it.

## Changed

- The interface font (Noto Sans) now comes with the application. Text looks the same on
  every system, and medium and semibold text uses real weights instead of the nearest
  installed one or a bold drawn by the browser engine, which could look blurred.
- The light theme has more contrast: text, secondary text and borders are darker.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
