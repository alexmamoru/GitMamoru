//! Staging, unstaging and discarding whole files (STAGE-1..5), and creating
//! commits (COMMIT-1, COMMIT-2, COMMIT-4, COMMIT-12).
//!
//! Paths go to Git on stdin as a NUL-separated list (`--pathspec-from-file`),
//! so any number of files and any file name work; the runner makes every
//! pathspec literal.

use std::path::{Component, Path};

use serde::Serialize;
use ts_rs::TS;

use super::status::{self, ChangeKind, Head};
use super::{Git, GitError, RunOptions};

/// Checks that `path` is a plain path inside the working tree.
pub fn validate_path(path: &str) -> Result<(), GitError> {
    let p = Path::new(path);
    let inside = !path.is_empty()
        && !path.contains('\0')
        && p.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    if inside { Ok(()) } else { Err(GitError::InvalidInput("invalid file path")) }
}

pub(crate) fn pathspec_input(paths: &[String]) -> Result<Vec<u8>, GitError> {
    if paths.is_empty() {
        return Err(GitError::InvalidInput("no files given"));
    }
    let mut input = Vec::new();
    for path in paths {
        validate_path(path)?;
        input.extend_from_slice(path.as_bytes());
        input.push(0);
    }
    Ok(input)
}

fn with_paths(git: &Git, root: &Path, args: &[&str], paths: &[String]) -> Result<(), GitError> {
    let input = pathspec_input(paths)?;
    let mut all: Vec<&str> = args.to_vec();
    all.extend(["--pathspec-from-file=-", "--pathspec-file-nul"]);
    git.run_with(root, all, RunOptions::write().input(&input))?;
    Ok(())
}

fn has_commits(git: &Git, root: &Path) -> Result<bool, GitError> {
    let output =
        git.run_with(root, ["rev-parse", "-q", "--verify", "HEAD^{commit}"], RunOptions::read().ok_codes(&[0, 1]))?;
    Ok(output.code == 0)
}

/// Stages the files as they are in the working tree, including deletions.
pub fn stage(git: &Git, root: &Path, paths: &[String]) -> Result<(), GitError> {
    with_paths(git, root, &["add", "-A"], paths)
}

/// Takes the files out of the index again; the working tree is not touched.
pub fn unstage(git: &Git, root: &Path, paths: &[String]) -> Result<(), GitError> {
    if has_commits(git, root)? {
        with_paths(git, root, &["restore", "--staged"], paths)
    } else {
        // Before the first commit there is no HEAD to restore from.
        with_paths(git, root, &["rm", "--cached", "-r", "-q", "--ignore-unmatch"], paths)
    }
}

pub fn stage_all(git: &Git, root: &Path) -> Result<(), GitError> {
    git.run_with(root, ["add", "-A"], RunOptions::write())?;
    Ok(())
}

pub fn unstage_all(git: &Git, root: &Path) -> Result<(), GitError> {
    if has_commits(git, root)? {
        git.run_with(root, ["reset", "-q"], RunOptions::write())?;
    } else {
        git.run_with(root, ["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", "."], RunOptions::write())?;
    }
    Ok(())
}

/// Throws away unstaged changes: tracked files return to their staged (or
/// committed) content, untracked files are deleted. Staged changes stay.
/// Only paths Git reports as changed are touched.
pub fn discard(git: &Git, root: &Path, paths: &[String]) -> Result<(), GitError> {
    for path in paths {
        validate_path(path)?;
    }
    // As Git lists them: both names of a moved file are given, the old one to
    // bring back and the new one to delete.
    let report = status::read_plain(git, root)?;
    let mut tracked = Vec::new();
    let mut untracked = Vec::new();
    let mut announced = Vec::new();
    for path in paths {
        let entry = report.changes.entries.iter().find(|e| {
            &e.path == path || (e.worktree == Some(ChangeKind::Renamed) && e.orig_path.as_ref() == Some(path))
        });
        match entry {
            Some(entry) if entry.untracked => untracked.push(path.clone()),
            Some(entry) if entry.conflict.is_some() => {
                return Err(GitError::InvalidInput("conflicted files cannot be discarded here"));
            }
            // A new file only announced to the index (`git add -N`) has no
            // content there to return to: it is deleted like an untracked one.
            Some(entry)
                if &entry.path == path
                    && matches!(entry.worktree, Some(ChangeKind::Added | ChangeKind::Renamed | ChangeKind::Copied)) =>
            {
                announced.push(path.clone());
                untracked.push(path.clone());
            }
            Some(entry) if entry.worktree.is_some() => tracked.push(path.clone()),
            // Unchanged in the working tree, or unknown: nothing to discard.
            _ => {}
        }
    }
    if !announced.is_empty() {
        with_paths(git, root, &["rm", "--cached", "-q"], &announced)?;
    }
    if !tracked.is_empty() {
        with_paths(git, root, &["restore", "--worktree"], &tracked)?;
    }
    for chunk in untracked.chunks(500) {
        let mut args = vec!["clean", "-f", "-q", "--"];
        args.extend(chunk.iter().map(String::as_str));
        git.run_with(root, args, RunOptions::write())?;
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct CommitResult {
    pub oid: String,
    /// What Git and the hooks printed, e.g. hook warnings; may be empty.
    pub output: String,
}

/// Commits the index with `message`. Hooks run and signing follows the Git
/// configuration, as with `git commit` in a terminal.
/// `skip_hooks` runs `git commit --no-verify`: the pre-commit and commit-msg
/// hooks are not run.
pub fn commit(git: &Git, root: &Path, message: &str, amend: bool, skip_hooks: bool) -> Result<CommitResult, GitError> {
    if message.trim().is_empty() {
        return Err(GitError::InvalidInput("the commit message is empty"));
    }
    if message.contains('\0') {
        return Err(GitError::InvalidInput("the commit message contains a NUL character"));
    }
    let mut args = vec!["commit", "-F", "-"];
    if amend {
        args.push("--amend");
    }
    if skip_hooks {
        args.push("--no-verify");
    }
    let output = git.run_with(root, args, RunOptions::write().input(message.as_bytes()))?;
    let head = git.run(root, ["rev-parse", "HEAD"])?;
    let text = [output.stdout_str().unwrap_or_default().trim(), output.stderr.trim()]
        .iter()
        .filter(|s| !s.is_empty())
        .copied()
        .collect::<Vec<_>>()
        .join("\n");
    Ok(CommitResult { oid: head.stdout_str()?.trim().to_owned(), output: text })
}

/// Message of the last commit, for amending; `None` before the first commit.
pub fn last_message(git: &Git, root: &Path) -> Result<Option<String>, GitError> {
    if !has_commits(git, root)? {
        return Ok(None);
    }
    let output = git.run(root, ["log", "-1", "--no-show-signature", "--format=%B", "HEAD", "--"])?;
    Ok(Some(output.stdout_lossy().trim_end().to_owned()))
}

/// Whether HEAD points at a branch with commits (amend needs a commit).
pub fn can_amend(head: &Head) -> bool {
    !matches!(head, Head::Unborn { .. })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_must_stay_inside_the_working_tree() {
        for ok in ["a.txt", "dir/b c.rs", "ü/*.txt", ":weird", "./x"] {
            assert!(validate_path(ok).is_ok(), "{ok}");
        }
        for bad in ["", "/etc/passwd", "../up", "a/../../b", "a\0b"] {
            assert!(validate_path(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn pathspec_list_is_nul_separated() {
        assert_eq!(pathspec_input(&["a".into(), "b c".into()]).unwrap(), b"a\0b c\0");
        assert!(pathspec_input(&[]).is_err());
    }
}
