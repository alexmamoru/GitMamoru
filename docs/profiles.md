# Profiles

A profile keeps one part of your work apart from another, for example your job and your
own projects. Switch at the right end of the tab strip; make and edit profiles in
Settings > Profiles.

## What a profile has

- **Tabs:** the repositories you had open come back when you switch to the profile, also
  after a restart.
- **The list of repositories**, with favourites and groups. A repository can be in several
  profiles; *Move to profile* in its menu on the start page takes it to another one.
- **Accounts** of GitLab, GitHub and Bitbucket. Git over HTTPS uses only the accounts of
  the profile a command was started in.
- **The commit author** (name and e-mail), if you set one.
- **An SSH key**, if you choose one.

The theme, language, shortcuts and all other settings are shared.

What you had before profiles came is in the first profile, *Main*. Rename it if you like.

## Commit author and SSH key

GitMamoru gives them to Git for the commands it runs, its terminals and its agents.
Your `~/.gitconfig` and the repositories are not changed. The order is:

1. the repository's own `user.name`, `user.email` or `core.sshCommand`;
2. the profile;
3. your global Git configuration, including its `includeIf` rules.

Programs outside GitMamoru, such as another terminal, do not know the profile.

The chosen key is the first one offered to a server, and no other key of the SSH agent is
used. A key that `~/.ssh/config` names for that server may still be tried after it. Only
the path of the key is stored; SSH asks for its passphrase as usual.

In a terminal of a profile with its own author or key, `git config --global` fails with
"could not lock config file" instead of writing a setting only this profile would see. Use
`git config --file ~/.gitconfig …` or a terminal outside GitMamoru. A terminal opened
before you gave the profile its first author or key must be opened again.

## Switching and deleting

Terminals and agents of the profile you leave keep running and are there when you come
back. They end when GitMamoru closes. Background fetches run for the profile in use only.

Deleting a profile removes its tabs, its list of repositories and the tokens no other
profile uses, and stops its terminals and agents. The repositories stay on disk.
