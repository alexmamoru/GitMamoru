# Installing GitMamoru

GitMamoru runs on 64-bit Linux: Ubuntu 22.04 or newer, Debian 12 or newer, Linux Mint
21 or newer. It uses the `git` installed on the system (2.34 or newer).

Two packages are published for each release on the
[releases page](https://github.com/alexmamoru/GitMamoru/releases):

| Package | For | Size |
| --- | --- | --- |
| `GitMamoru_<version>_amd64.deb` | Ubuntu, Debian, Linux Mint: installed system-wide, in the menu | about 9 MB |
| `GitMamoru_<version>_amd64.AppImage` | any of these systems, without installing (one file, carries its libraries) | about 90 MB |

## DEB (recommended)

Install it with apt, which also installs what it needs (`git`, WebKitGTK):

```sh
sudo apt install ./GitMamoru_<version>_amd64.deb
```

Double-clicking the file opens it in the system's package installer, which does the
same. GitMamoru then appears in the menu under Development (or Programming).

## AppImage

```sh
chmod +x GitMamoru_<version>_amd64.AppImage
./GitMamoru_<version>_amd64.AppImage
```

The AppImage needs FUSE 2 to mount itself. Most desktops have it; if it does not start
and says `libfuse.so.2` is missing, either install it (`sudo apt install libfuse2`, on
Ubuntu 24.04 and newer `libfuse2t64`) or run it without mounting:

```sh
./GitMamoru_<version>_amd64.AppImage --appimage-extract-and-run
```

`git` must be installed (`sudo apt install git`).

## Updating

GitMamoru does not update itself yet. Settings > About shows the version you have and
opens the releases page.

- DEB: install the newer package the same way; it replaces the old one.
- AppImage: replace the file with the newer one.

Your repositories list, settings and GitLab accounts are kept: they are stored outside
the package (see below).

## Uninstalling

- DEB: `sudo apt remove git-mamoru` (or remove "GitMamoru" in the software manager).
- AppImage: delete the file.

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
