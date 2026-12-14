//! Branch operations (BR-1..3, BR-7, BR-8).

use std::path::Path;

use super::init::validate_branch_name;
use super::{Git, GitError, RunOptions, is_object_id};

/// A start point: a commit id or the full name of a branch or tag.
fn validate_start(start: &str) -> Result<(), GitError> {
    let reference = ["refs/heads/", "refs/remotes/", "refs/tags/"].iter().any(|p| start.starts_with(p));
    if (reference || is_object_id(start) || start == "HEAD")
        && !start.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        Ok(())
    } else {
        Err(GitError::InvalidInput("invalid start point"))
    }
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

/// Creates a local branch `local` tracking `remote_branch` (e.g. `origin/feature`) and switches to it.
pub fn checkout_remote(git: &Git, root: &Path, remote_branch: &str, local: &str) -> Result<(), GitError> {
    validate_branch_name(git, local)?;
    let full = format!("refs/remotes/{remote_branch}");
    validate_start(&full)?;
    git.run_with(root, ["switch", "--track", "-c", local, "--end-of-options", &full], RunOptions::write())?;
    Ok(())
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
