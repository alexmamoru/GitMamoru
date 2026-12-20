# GitMamoru 1.3.8

Pictures in diffs are shown as pictures.

**Package:** `GitMamoru_1.3.8_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## New

- **Preview** for SVG files: an SVG shown as a text diff can be switched to the pictures
  before and after, and back. The choice stays while you go from file to file.

## Fixed

- PNG, JPEG, GIF, WebP, BMP and ICO files showed as garbled text when the repository's
  `.gitattributes` made Git diff them as text. They are shown as images now.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
