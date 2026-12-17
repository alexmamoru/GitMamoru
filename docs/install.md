# Installing GitMamoru

GitMamoru runs on 64-bit Linux: Ubuntu 22.04 or newer, Debian 12 or newer, Linux Mint
21 or newer. It uses the `git` installed on the system (2.34 or newer).

Each release is published as a DEB package, `GitMamoru_<version>_amd64.deb` (about
9 MB), on the [releases page](https://github.com/alexmamoru/GitMamoru/releases).

## Installing

Install it with apt, which also installs what it needs (`git`, WebKitGTK):

```sh
sudo apt install ./GitMamoru_<version>_amd64.deb
```

Double-clicking the file opens it in the system's package installer, which does the
same. GitMamoru then appears in the menu under Development (or Programming).

## Updating

GitMamoru looks for a newer version at the start and every ten minutes, and tells about it under
the bell at the top right. **Download DEB** saves the package in your downloads folder and
verifies its checksum; **Install** opens it in the system's package installer. Restart
GitMamoru afterwards. Settings > About shows the version you have, and turns the check
off.

A package from the releases page can also be installed by hand as above; it replaces the
old one. Version 1.0.0 does not look for updates, so leave it this way.

Your repositories list, settings and accounts are kept: they are stored outside
the package (see below).

## Uninstalling

`sudo apt remove git-mamoru`, or remove "GitMamoru" in the software manager.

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
