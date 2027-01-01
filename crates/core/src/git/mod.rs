//! Layer A: the local Git core. Everything here works without a network and
//! without any provider. Only `runner` starts the `git` executable.

pub mod askpass;
pub mod blob;
pub mod branches;
pub mod clone;
pub mod commit;
pub mod commit_graph;
pub mod compare;
pub mod config;
pub mod conflict_check;
pub mod conflicts;
pub mod detect;
pub mod diff;
pub mod edit;
pub mod files;
pub mod graph;
pub mod history;
pub mod init;
pub mod interactive;
pub mod log;
pub mod operations;
pub mod profile;
pub mod progress;
pub mod refs;
pub mod remotes;
pub mod repository;
pub mod reword;
pub mod runner;
pub mod session;
pub mod staging;
pub mod stash;
pub mod status;
pub mod sync;
pub mod tags;
pub mod undo;
pub mod watch;
pub mod worktrees;

use std::io;
use std::path::{Path, PathBuf};

pub use runner::{Access, CancelToken, Git, GitOutput, GitStream, RunOptions};

/// Accepts a full or abbreviated object id (4 to 64 hex digits).
pub fn is_object_id(value: &str) -> bool {
    (4..=64).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Whether `name` is a commit id, HEAD or the full name of a branch or tag:
/// nothing Git could take for an option or a range.
pub(crate) fn is_revision(name: &str) -> bool {
    let reference = ["refs/heads/", "refs/remotes/", "refs/tags/"].iter().any(|p| name.starts_with(p));
    (reference || is_object_id(name) || name == "HEAD") && !name.chars().any(|c| c.is_control() || c.is_whitespace())
}

/// The object `spec` names, or `None` when there is none.
pub(crate) fn rev_parse(git: &Git, root: &Path, spec: &str) -> Result<Option<String>, GitError> {
    let output =
        git.run_with(root, ["rev-parse", "--verify", "--quiet", spec], RunOptions::read().ok_codes(&[0, 1]))?;
    Ok(if output.code == 0 { Some(output.stdout_str()?.trim().to_owned()) } else { None })
}

/// The commit `spec` names; an error when there is none.
pub(crate) fn commit_of(git: &Git, root: &Path, spec: &str) -> Result<String, GitError> {
    let output = git.run(root, ["rev-parse", "--verify", "--end-of-options", &format!("{spec}^{{commit}}")])?;
    Ok(output.stdout_str()?.trim().to_owned())
}

#[derive(Debug, thiserror::Error)]
pub enum GitError {
    #[error("git executable not found: {}", .0.display())]
    NotFound(PathBuf),
    #[error("git {version} is older than the required {required}")]
    Unsupported { version: String, required: String },
    #[error("git could not be started: {0}")]
    Spawn(#[source] io::Error),
    #[error("the file is not an SSH key")]
    NotAnSshKey,
    /// Git ran and reported failure. `command` is the subcommand only; the
    /// arguments are left out because they can contain credentials.
    #[error("git {command} failed with exit code {code:?}")]
    Failed { command: String, code: Option<i32>, stderr: String },
    #[error("cancelled")]
    Cancelled,
    #[error("path does not exist: {}", .0.display())]
    PathNotFound(PathBuf),
    #[error("not a directory: {}", .0.display())]
    NotADirectory(PathBuf),
    #[error("the path is inside the .git directory of a repository")]
    InsideGitDir,
    #[error("already a Git repository: {}", .0.display())]
    AlreadyRepository(PathBuf),
    #[error("destination exists and is not empty: {}", .0.display())]
    DestinationNotEmpty(PathBuf),
    #[error("invalid input: {0}")]
    InvalidInput(&'static str),
    /// The repository is not in the state an undo or redo expects.
    #[error("the repository changed: {0}")]
    Stale(&'static str),
    /// A cherry-pick without a commit ran into conflicts and was taken back.
    #[error("the commits conflict with the files here")]
    PickConflicts,
    #[error("unexpected output from git: {0}")]
    Unexpected(&'static str),
    #[error(transparent)]
    Io(#[from] io::Error),
}

impl GitError {
    /// Why Git failed, when it ran and did.
    pub(crate) fn failure_kind(&self) -> Option<FailureKind> {
        match self {
            GitError::Failed { stderr, .. } => Some(classify_failure(stderr)),
            _ => None,
        }
    }
}

/// Why a Git command failed, derived from its English stderr (the runner
/// forces the C locale, so the messages are stable).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailureKind {
    NotARepository,
    UnsafeRepository,
    Authentication,
    Network,
    /// `user.name` / `user.email` are not set.
    IdentityMissing,
    /// Uncommitted changes would be overwritten (checkout, pull, merge).
    LocalChanges,
    /// The branch has commits that are not merged anywhere.
    NotMerged,
    /// The remote has commits the push would overwrite.
    Rejected,
    /// The remote has a tag of the same name on another commit.
    TagDiffers,
    /// The index has nothing new: an empty commit, or changes already here.
    NothingToCommit,
    /// Only a fast-forward was wanted, but both branches have moved.
    Diverged,
    /// A merge or rebase stopped on conflicts.
    Conflict,
    /// Files still have unresolved conflicts, so Git refuses (e.g. stash).
    Unmerged,
    /// The branch is checked out in another worktree (WT-5).
    InOtherWorktree,
    /// A worktree has uncommitted or untracked files and is not removed (WT-6).
    WorktreeDirty,
    Other,
}

/// Whether all that a fetch or push left out are tags that differ.
fn only_tags_differ(text: &str) -> bool {
    let mut refused = text.lines().filter(|line| line.contains("[rejected]")).peekable();
    refused.peek().is_some()
        && refused.all(|line| line.contains("would clobber existing tag") || line.contains("(already exists)"))
        && !text.contains("fatal:")
}

pub fn classify_failure(stderr: &str) -> FailureKind {
    let text = stderr.to_ascii_lowercase();
    let has = |patterns: &[&str]| patterns.iter().any(|p| text.contains(p));
    if has(&["please tell me who you are", "author identity unknown", "empty ident name"]) {
        FailureKind::IdentityMissing
    } else if has(&[
        "is already used by worktree",
        "is already checked out at",
        "used by worktree at '",
        "' checked out at '",
    ]) {
        FailureKind::InOtherWorktree
    } else if has(&["contains modified or untracked files"]) {
        FailureKind::WorktreeDirty
    } else if has(&[
        "would be overwritten by",
        "please commit your changes or stash them",
        "please commit or stash them",
        "you have unstaged changes",
        "your index contains uncommitted changes",
        "your local changes would be overwritten",
    ]) {
        FailureKind::LocalChanges
    } else if has(&["is not fully merged"]) {
        FailureKind::NotMerged
    } else if only_tags_differ(&text) {
        FailureKind::TagDiffers
    } else if has(&["[rejected]", "non-fast-forward", "updates were rejected", "stale info"]) {
        FailureKind::Rejected
    } else if has(&["not possible to fast-forward"]) {
        FailureKind::Diverged
    } else if has(&["needs merge", "you need to resolve your current index first", "unmerged files"]) {
        FailureKind::Unmerged
    } else if has(&["conflict (", "automatic merge failed", "could not apply", "resolve all conflicts"]) {
        FailureKind::Conflict
    } else if has(&[
        "nothing to commit",
        "nothing added to commit",
        "no changes added to commit",
        "is now empty, possibly due to conflict resolution",
    ]) {
        FailureKind::NothingToCommit
    } else if has(&["detected dubious ownership"]) {
        FailureKind::UnsafeRepository
    } else if has(&["not a git repository"]) {
        FailureKind::NotARepository
    } else if has(&[
        "authentication failed",
        "could not read username",
        "could not read password",
        "terminal prompts disabled",
        "permission denied (publickey",
        "host key verification failed",
        "invalid username or password",
        "access denied",
        "returned error: 401",
        "returned error: 403",
    ]) {
        FailureKind::Authentication
    } else if has(&[
        "could not resolve host",
        "failed to connect",
        "connection timed out",
        "connection refused",
        "network is unreachable",
        "could not read from remote repository",
        "unable to access",
    ]) {
        FailureKind::Network
    } else {
        FailureKind::Other
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_common_failures() {
        let cases = [
            ("fatal: not a git repository (or any of the parent directories): .git", FailureKind::NotARepository),
            ("fatal: detected dubious ownership in repository at '/x'", FailureKind::UnsafeRepository),
            ("fatal: could not read Username for 'https://h': terminal prompts disabled", FailureKind::Authentication),
            (
                "git@h: Permission denied (publickey).\nfatal: Could not read from remote repository.",
                FailureKind::Authentication,
            ),
            (
                "fatal: unable to access 'https://h/': The requested URL returned error: 403",
                FailureKind::Authentication,
            ),
            ("fatal: unable to access 'https://h/': Could not resolve host: h", FailureKind::Network),
            ("fatal: Remote branch nope not found in upstream origin", FailureKind::Other),
            (" ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs", FailureKind::Rejected),
            ("CONFLICT (content): Merge conflict in a.txt\nAutomatic merge failed", FailureKind::Conflict),
            (" ! [rejected]        v1 -> v1  (would clobber existing tag)", FailureKind::TagDiffers),
            (" ! [rejected] v1 -> v1 (already exists)\nerror: failed to push some refs", FailureKind::TagDiffers),
            (" ! [rejected] v1 -> v1 (already exists)\n ! [rejected] m -> m (fetch first)", FailureKind::Rejected),
            ("error: cannot delete branch 'f' used by worktree at '/w'", FailureKind::InOtherWorktree),
            ("error: Cannot delete branch 'f' checked out at '/w'", FailureKind::InOtherWorktree),
            ("On branch main\nnothing to commit, working tree clean", FailureKind::NothingToCommit),
            ("hint: Diverging branches\nfatal: Not possible to fast-forward, aborting.", FailureKind::Diverged),
            ("f: needs merge\n", FailureKind::Unmerged),
            ("*** Please tell me who you are.\n\nRun\n  git config --global user.email", FailureKind::IdentityMissing),
        ];
        for (stderr, kind) in cases {
            assert_eq!(classify_failure(stderr), kind, "{stderr}");
        }
    }
}
