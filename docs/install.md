# Installing GitMamoru

GitMamoru runs on 64-bit Linux: Ubuntu 22.04 or newer, Debian 12 or newer, Linux Mint
21 or newer, Fedora 44 or newer; a version for [macOS](#macos) is in beta. It uses the `git` installed on the
system (2.34 or newer).

Each release is published on the
[releases page](https://github.com/alexmamoru/GitMamoru/releases) as two packages of about
10 MB. Take the one for your system:

- Ubuntu, Debian, Linux Mint: `GitMamoru_<version>_amd64.deb`
- Fedora: `GitMamoru-<version>-1.x86_64.rpm` (since 1.3.17)

## Installing

The system's package manager also installs what GitMamoru needs (`git`, WebKitGTK).

Ubuntu, Debian, Linux Mint:

```sh
sudo apt install ./GitMamoru_<version>_amd64.deb
```

Fedora:

```sh
sudo dnf install ./GitMamoru-<version>-1.x86_64.rpm
```

The RPM is not signed, so dnf says that it skipped the OpenPGP check.

Double-clicking the DEB opens it in the system's package installer, which does the
same. GitMamoru then appears in the menu under Development (or Programming).

## Updating

GitMamoru looks for a newer version at the start and every ten minutes, and tells about it under
the bell at the top right. **Download package** saves the one for your system in your downloads folder
and verifies its checksum. **Install** opens a DEB in the system's package installer; on
Fedora it asks for the administrator's password and installs the RPM with dnf. Restart
GitMamoru afterwards. Settings > About shows the version you have, and turns the check
off.

A package from the releases page can also be installed by hand as above; it replaces the
old one. Version 1.0.0 does not look for updates, so leave it this way.

Your repositories list, settings and accounts are kept: they are stored outside
the package (see below).

## Uninstalling

`sudo apt remove git-mamoru` (Fedora: `sudo dnf remove git-mamoru`), or remove "GitMamoru" in the software manager.

This leaves your settings. To remove them too:

```sh
rm -rf ~/.local/share/io.github.alexmamoru.GitMamoru \
       ~/.config/io.github.alexmamoru.GitMamoru \
       ~/.cache/io.github.alexmamoru.GitMamoru
```

Tokens kept in the system keyring stay there; remove the accounts in
Settings > Integrations before uninstalling to delete them, or remove the entries named
"GitMamoru" in the keyring application (Passwords and Keys, or KWallet).

Your repositories are never touched by installing or removing GitMamoru.

## macOS

The version for macOS 13 and later (Apple Silicon and Intel) is a beta: it passes the
automated tests on a Mac, but was not tried by hand. It is on the
[releases page](https://github.com/alexmamoru/GitMamoru/releases), marked as a pre-release.

1. Open `GitMamoru_<version>_universal.dmg` and drag GitMamoru to Applications.
2. The application is not signed with an Apple Developer ID yet, so macOS refuses its first
   start. Try to open it once, then go to System Settings > Privacy & Security, find the
   message about GitMamoru and choose **Open Anyway**. On macOS 13 and 14 it is enough to
   Control-click the application and choose **Open**. This is needed once.
3. Git comes with Apple's command line tools (`xcode-select --install`) or from Homebrew
   (`brew install git`); GitMamoru finds either.

To update, download the new version from the message under the bell, open the disk image,
quit GitMamoru and replace it in Applications. macOS may ask again whether GitMamoru may
use its tokens in the Keychain, because an unsigned application counts as a new one.

To uninstall, move GitMamoru to the Trash. Its settings are in
`~/Library/Application Support/io.github.alexmamoru.GitMamoru`; tokens are in Keychain
Access under "GitMamoru".
