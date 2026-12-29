# GitMamoru 1.3.17

A package for Fedora, which GitMamoru can also update itself.

**Packages:** `GitMamoru-1.3.17-1.x86_64.rpm` for Fedora 44+, `GitMamoru_1.3.17_amd64.deb`
for Ubuntu 22.04+, Debian 12+ and Linux Mint 21+. See
[installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

This release is for Linux. For macOS there is a separate
[beta, 1.3.2](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.3.2).

## Added

- An RPM package for Fedora. Install it once by hand:
  `sudo dnf install ./GitMamoru-1.3.17-1.x86_64.rpm`. It is not signed, so dnf says that it
  skipped the OpenPGP check.
- From then on GitMamoru updates itself on Fedora: it downloads the RPM of a new version,
  verifies its checksum and installs it with dnf after asking for the administrator's
  password.

On Ubuntu, Debian and Linux Mint updates work as before.

## Before you update

- Coming from 1.1.2 or earlier: the application database is converted at the first start,
  and those versions cannot open it afterwards. See the
  [1.2.0 notes](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.0).
