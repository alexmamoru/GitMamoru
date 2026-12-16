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

GitMamoru does not update itself yet. Settings > About shows the version you have and
opens the releases page.

Install the newer package the same way; it replaces the old one.

Your repositories list, settings and GitLab accounts are kept: they are stored outside
the package (see below).

## Uninstalling

`sudo apt remove git-mamoru`, or remove "GitMamoru" in the software manager.

This leaves your settings. To remove them too:

```sh
rm -rf ~/.local/share/io.github.alexmamoru.GitMamoru \
       ~/.config/io.github.alexmamoru.GitMamoru \
       ~/.cache/io.github.alexmamoru.GitMamoru
```

GitLab tokens kept in the system keyring stay there; remove the GitLab accounts in
Settings > Integrations before uninstalling to delete them, or remove the entries named
"GitMamoru" in the keyring application (Passwords and Keys, or KWallet).

Your repositories are never touched by installing or removing GitMamoru.
