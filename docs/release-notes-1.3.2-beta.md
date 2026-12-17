# GitMamoru 1.3.2 for macOS, beta

The first version of GitMamoru for macOS. Linux users need nothing from here: their version
is [1.2.7](https://github.com/alexmamoru/GitMamoru/releases/tag/v1.2.7).

**Please read this first.** Nobody has worked with this version by hand on a Mac yet. It was
built on the Macs of GitHub Actions (macOS 15, Apple Silicon), where all automated tests
pass, and looked at on screenshots. Intel Macs and other versions of macOS were not tried.
Keep a copy of work that matters, and
[tell us what does not work](https://github.com/alexmamoru/GitMamoru/issues).

**Package:** `GitMamoru_1.3.2_universal.dmg`, for macOS 13 and later, Apple Silicon and
Intel.

## Installing

1. Open the disk image and drag GitMamoru to Applications.
2. The application is not signed with an Apple Developer ID, so macOS refuses its first
   start. Try to open it once, then choose **Open Anyway** in System Settings > Privacy &
   Security. On macOS 13 and 14, Control-click the application and choose **Open**.
3. Git comes with Apple's command line tools (`xcode-select --install`) or from Homebrew
   (`brew install git`).

More in [installing GitMamoru](https://github.com/alexmamoru/GitMamoru/blob/v1.3.2/docs/install.md#macos).

## What it has

Everything the Linux version has: the commit graph, staging down to single lines, merge,
rebase and conflicts, worktrees, GitLab, GitHub and Bitbucket, profiles, agents and a
terminal. For macOS:

- Cmd shortcuts and the application menu, in English, Russian and Ukrainian.
- Git, hooks and agents found where your terminal finds them, also with Homebrew.
- Tokens in the Keychain.

## Not tried yet

- Scrolling with a trackpad, dragging tabs and commits, file dialogs.
- Accounts of GitLab, GitHub and Bitbucket on a Mac.
- Signing in to remotes: SSH keys with a passphrase, HTTPS.
- The first start of the downloaded application, and replacing it with a newer one.

GitMamoru tells about new versions under the bell, but not about new betas: look for those
on the [releases page](https://github.com/alexmamoru/GitMamoru/releases).
