//! Proactive conflict detection (CONF-10): would the current branch conflict
//! with its merge target? Computed by `git merge-tree --write-tree`, which
//! merges in memory: the working tree, the index and the refs are untouched.

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::{Git, GitError, RunOptions, is_object_id};

/// Oldest Git with `merge-tree --write-tree`.
pub const MIN_GIT: (u32, u32) = (2, 38);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ConflictCheck {
    /// The branch the current one was checked against, e.g. `origin/main`.
    pub target: String,
    /// Files that would conflict; empty when the merge would be clean.
    pub files: Vec<String>,
}

/// The default target: the remote's default branch (`origin/HEAD`), else
/// `origin/main` or `origin/master`. `None` without such a branch.
pub fn default_target(git: &Git, root: &Path) -> Result<Option<String>, GitError> {
    let head = git.run_with(
        root,
        ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"],
        RunOptions::read().ok_codes(&[0, 1, 128]),
    )?;
    let name = head.stdout_str()?.trim().to_owned();
    if head.code == 0 && !name.is_empty() {
        return Ok(Some(name));
    }
    for candidate in ["origin/main", "origin/master"] {
        let found = git.run_with(
            root,
            ["rev-parse", "--verify", "--quiet", &format!("refs/remotes/{candidate}")],
            RunOptions::read().ok_codes(&[0, 1]),
        )?;
        if found.code == 0 {
            return Ok(Some(candidate.to_owned()));
        }
    }
    Ok(None)
}

/// A branch name as given by the user or `default_target`, checked to be a
/// local or remote-tracking branch.
fn resolve(git: &Git, root: &Path, target: &str) -> Result<String, GitError> {
    if target.is_empty() || target.starts_with('-') || target.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(GitError::InvalidInput("invalid target branch"));
    }
    for prefix in ["refs/remotes/", "refs/heads/"] {
        let full = format!("{prefix}{target}");
        let found =
            git.run_with(root, ["rev-parse", "--verify", "--quiet", &full], RunOptions::read().ok_codes(&[0, 1]))?;
        if found.code == 0 {
            return Ok(full);
        }
    }
    Err(GitError::InvalidInput("the target branch does not exist"))
}

/// Checks HEAD against `target`. `None` when HEAD has no commit or is the target.
pub fn check(git: &Git, root: &Path, target: &str) -> Result<Option<ConflictCheck>, GitError> {
    let full = resolve(git, root, target)?;
    let head = git.run_with(
        root,
        ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
        RunOptions::read().ok_codes(&[0, 1]),
    )?;
    let head = head.stdout_str()?.trim().to_owned();
    if head.is_empty() {
        return Ok(None);
    }
    let output = git.run_with(
        root,
        ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "HEAD", &full],
        // 0: clean merge, 1: conflicts.
        RunOptions::read().ok_codes(&[0, 1]),
    )?;
    // "<tree>\0<file>\0<file>\0…" — the files only when there are conflicts.
    let mut parts = output.stdout.split(|b| *b == 0).filter(|p| !p.is_empty());
    parts.next();
    let mut files: Vec<String> =
        if output.code == 1 { parts.map(|p| String::from_utf8_lossy(p).into_owned()).collect() } else { Vec::new() };
    files.dedup();
    Ok(Some(ConflictCheck { target: target.to_owned(), files }))
}

/// The tree merging `theirs` into `ours` would give, computed in memory
/// (only objects are written). `None` when the merge has conflicts.
pub fn merge_preview(git: &Git, root: &Path, ours: &str, theirs: &str) -> Result<Option<String>, GitError> {
    if !is_object_id(ours) || !is_object_id(theirs) {
        return Err(GitError::InvalidInput("invalid commit id"));
    }
    let output = git.run_with(
        root,
        ["merge-tree", "--write-tree", "--no-messages", ours, theirs],
        // 0: clean merge, 1: conflicts.
        RunOptions::read().ok_codes(&[0, 1]),
    )?;
    if output.code != 0 {
        return Ok(None);
    }
    let tree = output.stdout_str()?.lines().next().unwrap_or("").trim().to_owned();
    Ok(is_object_id(&tree).then_some(tree))
}
