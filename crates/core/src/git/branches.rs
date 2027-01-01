//! Branch operations (BR-1..3, BR-7, BR-8).

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::init::validate_branch_name;
use super::{Git, GitError, RunOptions, is_object_id, is_revision};

/// A start point: a commit id or the full name of a branch or tag.
pub(super) fn validate_start(start: &str) -> Result<(), GitError> {
    if is_revision(start) { Ok(()) } else { Err(GitError::InvalidInput("invalid start point")) }
}

/// Creates `name` at `start` (HEAD when `None`), and switches to it when `checkout`.
pub fn create(git: &Git, root: &Path, name: &str, start: Option<&str>, checkout: bool) -> Result<(), GitError> {
    validate_branch_name(git, name)?;
    let start = start.unwrap_or("HEAD");
    validate_start(start)?;
    let args: Vec<&str> = if checkout {
        vec!["switch", "--no-track", "-c", name, "--end-of-options", start]
    } else {
        vec!["branch", "--no-track", "--end-of-options", name, start]
    };
    git.run_with(root, args, RunOptions::write())?;
    Ok(())
}

/// Switches to a local branch. Git refuses when local changes would be overwritten.
pub fn checkout(git: &Git, root: &Path, name: &str) -> Result<(), GitError> {
    validate_branch_name(git, name)?;
    git.run_with(root, ["switch", "--no-guess", "--end-of-options", name], RunOptions::write())?;
    Ok(())
}

/// What checking out a remote branch did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RemoteCheckout {
    /// A new local branch tracking the remote one.
    Created,
    /// The local branch of that name was already there, at the same commit.
    Switched,
    /// The local branch was behind: it was fast-forwarded to the remote one.
    FastForwarded,
    /// The local branch has commits of its own: switched to it as it is.
    Diverged,
}

/// Checks out `remote_branch` (e.g. `origin/feature`) as the local branch
/// `local`. When `local` already exists, as in the reference, it is used: a
/// fast-forward brings it to the remote branch first when it is only behind;
/// with commits of its own it is left as it is.
pub fn checkout_remote(git: &Git, root: &Path, remote_branch: &str, local: &str) -> Result<RemoteCheckout, GitError> {
    validate_branch_name(git, local)?;
    let full = format!("refs/remotes/{remote_branch}");
    validate_start(&full)?;
    let local_ref = format!("refs/heads/{local}");
    let exists =
        git.run_with(root, ["show-ref", "--verify", "--quiet", &local_ref], RunOptions::read().ok_codes(&[0, 1]))?;
    if exists.code != 0 {
        git.run_with(root, ["switch", "--track", "-c", local, "--end-of-options", &full], RunOptions::write())?;
        return Ok(RemoteCheckout::Created);
    }
    let oid = |name: &str| -> Result<String, GitError> {
        Ok(git.run(root, ["rev-parse", "--verify", "--end-of-options", name])?.stdout_str()?.trim().to_owned())
    };
    let (mine, theirs) = (oid(&local_ref)?, oid(&full)?);
    let head = git.run_with(root, ["symbolic-ref", "--quiet", "HEAD"], RunOptions::read().ok_codes(&[0, 1]))?;
    let current = head.stdout_str()?.trim() == local_ref;
    let outcome = if mine == theirs {
        RemoteCheckout::Switched
    } else {
        let behind =
            git.run_with(root, ["merge-base", "--is-ancestor", &mine, &theirs], RunOptions::read().ok_codes(&[0, 1]))?;
        if behind.code != 0 {
            RemoteCheckout::Diverged
        } else if current {
            git.run_with(root, ["merge", "--ff-only", "--quiet", "--end-of-options", &full], RunOptions::write())?;
            RemoteCheckout::FastForwarded
        } else {
            // Git refuses anything but a fast-forward here, and a branch
            // checked out in another worktree.
            git.run_with(
                root,
                ["fetch", "--quiet", "--no-write-fetch-head", ".", &format!("{full}:{local_ref}")],
                RunOptions::write(),
            )?;
            RemoteCheckout::FastForwarded
        }
    };
    if !current
        && let Err(error) = git.run_with(root, ["switch", "--no-guess", "--end-of-options", local], RunOptions::write())
    {
        if matches!(outcome, RemoteCheckout::FastForwarded) {
            // Nothing happens, or everything: the branch goes back.
            git.run_with(root, ["update-ref", &local_ref, &mine, &theirs], RunOptions::write())?;
        }
        return Err(error);
    }
    Ok(outcome)
}

/// Checks out a commit without a branch (detached HEAD).
pub fn checkout_detached(git: &Git, root: &Path, oid: &str) -> Result<(), GitError> {
    if !is_object_id(oid) {
        return Err(GitError::InvalidInput("invalid commit id"));
    }
    git.run_with(root, ["switch", "--detach", "--end-of-options", oid], RunOptions::write())?;
    Ok(())
}

pub fn rename(git: &Git, root: &Path, old: &str, new: &str) -> Result<(), GitError> {
    validate_branch_name(git, old)?;
    validate_branch_name(git, new)?;
    git.run_with(root, ["branch", "-m", "--end-of-options", old, new], RunOptions::write())?;
    Ok(())
}

/// Deletes a local branch. Without `force`, Git refuses a branch whose commits
/// are not merged anywhere; with it they may become unreachable.
pub fn delete(git: &Git, root: &Path, name: &str, force: bool) -> Result<(), GitError> {
    validate_branch_name(git, name)?;
    let flag = if force { "-D" } else { "-d" };
    git.run_with(root, ["branch", flag, "--end-of-options", name], RunOptions::write())?;
    Ok(())
}

/// Sets (`Some`, e.g. `origin/main`) or removes (`None`) the upstream of a local branch.
pub fn set_upstream(git: &Git, root: &Path, branch: &str, upstream: Option<&str>) -> Result<(), GitError> {
    validate_branch_name(git, branch)?;
    match upstream {
        Some(upstream) => {
            validate_start(&format!("refs/remotes/{upstream}"))?;
            let flag = format!("--set-upstream-to={upstream}");
            git.run_with(root, ["branch", &flag, "--end-of-options", branch], RunOptions::write())?;
        }
        None => {
            git.run_with(root, ["branch", "--unset-upstream", "--end-of-options", branch], RunOptions::write())?;
        }
    }
    Ok(())
}

/// Fast-forwards the local branch `branch`, not checked out here, to the
/// commit of the local branch `to` (as the reference's "Fast-forward prod to
/// <current>"). Git refuses anything but a fast-forward, and a branch checked
/// out in another worktree.
pub fn fast_forward_branch(git: &Git, root: &Path, branch: &str, to: &str) -> Result<(), GitError> {
    validate_branch_name(git, branch)?;
    validate_branch_name(git, to)?;
    if branch == to {
        return Err(GitError::InvalidInput("a branch cannot be fast-forwarded to itself"));
    }
    let refspec = format!("refs/heads/{to}:refs/heads/{branch}");
    git.run_with(root, ["fetch", "--quiet", "--no-write-fetch-head", ".", &refspec], RunOptions::write())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_points() {
        for ok in ["HEAD", "refs/heads/main", "refs/remotes/origin/x", "refs/tags/v1", "0123abcd"] {
            assert!(validate_start(ok).is_ok(), "{ok}");
        }
        for bad in ["main", "--all", "refs/heads/a b", "HEAD~1", ""] {
            assert!(validate_start(bad).is_err(), "{bad}");
        }
    }
}
