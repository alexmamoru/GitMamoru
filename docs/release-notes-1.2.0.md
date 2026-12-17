# GitMamoru 1.2.0

Profiles keep the tabs, accounts, commit author and SSH key of work and personal projects
apart.

**Package:** `GitMamoru_1.2.0_amd64.deb` for Ubuntu 22.04+, Debian 12+ and Linux Mint
21+. See [installing, updating and uninstalling](https://github.com/alexmamoru/GitMamoru/blob/main/docs/install.md).

## New

- **Profiles.** Each has its own tabs, list of repositories, favourites, groups and
  GitLab, GitHub and Bitbucket accounts. Switch at the right end of the tab strip; make
  and edit them in Settings > Profiles.
- **Commit author and SSH key per profile**, both optional. They apply in GitMamoru, its
  terminals and its agents; your `~/.gitconfig` and the repositories are not changed, and
  a repository's own settings win.
- **Terminals and agents** of the profile you leave keep running until you come back.
- **Move to profile** in the menu of a repository on the start page.

More in [Profiles](https://github.com/alexmamoru/GitMamoru/blob/main/docs/profiles.md).

## Before you update

- Everything you have goes to the first profile, *Main*.
- The application database is converted at the first start, and 1.1.2 and earlier cannot
  open it afterwards. To be able to go back, close GitMamoru and copy the folder
  `~/.local/share/io.github.alexmamoru.GitMamoru` first.

## Known limits

- A key that `~/.ssh/config` names for a server may be tried after the profile's key.
- In a terminal of a profile with its own author or key, `git config --global` fails
  instead of writing a setting only this profile would see; use
  `git config --file ~/.gitconfig`.
- SSH keys of profiles were tested with a stand-in for `ssh`, not with real servers.
