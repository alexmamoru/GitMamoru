//! Undo and redo of local operations (UNDO-2, UNDO-3).
//!
//! An operation is recorded as the values of HEAD and the local branches
//! before and after it. Undo puts the "before" values back, redo the "after"
//! values, and both refuse when the repository is not exactly in the state
//! the step starts from: nothing is guessed. Working tree changes are never
//! overwritten: a soft move keeps the index and the files, a "keep" move and a
//! checkout are refused by Git when they would lose local changes.

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::repository::operation_in_progress;
use super::{Git, GitError, RunOptions, is_object_id};

const HEADS: &str = "refs/heads/";

/// A local branch and the commit it points to; `None` when it does not exist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BranchTip {
    pub name: String,
    pub oid: Option<String>,
}

/// HEAD and local branches. A snapshot lists every branch; a step to restore
/// lists only the branches the operation changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RefState {
    /// The checked-out branch; `None` when HEAD is detached.
    pub head: Option<String>,
    /// The commit HEAD points to; `None` before the first commit.
    pub head_oid: Option<String>,
    pub branches: Vec<BranchTip>,
    /// A merge, rebase or similar operation is in progress.
    pub busy: bool,
}

/// How the current branch is moved back or forward.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum UndoMode {
    /// Only the branch moves; the index and the files stay (commit, amend,
    /// soft or mixed reset). Undoing a commit leaves its changes staged.
    Soft,
    /// The index follows the branch, the files stay (undoing a mixed reset).
    Mixed,
    /// The files follow the branch, keeping local changes (`reset --keep`).
    Keep,
}

/// The current values of HEAD and of all local branches.
pub fn snapshot(git: &Git, root: &Path) -> Result<RefState, GitError> {
    let git_dir = git.run(root, ["rev-parse", "--absolute-git-dir"])?;
    let busy = operation_in_progress(Path::new(git_dir.stdout_str()?.trim_end_matches('\n'))).is_some();
    let symbolic = git.run_with(root, ["symbolic-ref", "--quiet", "HEAD"], RunOptions::read().ok_codes(&[0, 1]))?;
    let head = symbolic.stdout_str()?.trim_end_matches('\n').strip_prefix(HEADS).map(str::to_owned);
    let oid = git.run_with(
        root,
        ["rev-parse", "--quiet", "--verify", "HEAD^{commit}"],
        RunOptions::read().ok_codes(&[0, 1]),
    )?;
    let head_oid = Some(oid.stdout_str()?.trim().to_owned()).filter(|o| !o.is_empty());
    let refs = git.run(root, ["for-each-ref", "--format=%(refname)%00%(objectname)", HEADS])?;
    let branches = refs
        .stdout_str()?
        .lines()
        .filter_map(|line| {
            let (name, oid) = line.split_once('\0')?;
            Some(BranchTip { name: name.strip_prefix(HEADS)?.to_owned(), oid: Some(oid.to_owned()) })
        })
        .collect();
    Ok(RefState { head, head_oid, branches, busy })
}

/// What one operation changed: HEAD and the branches that differ.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UndoStep {
    pub before: RefState,
    pub after: RefState,
}

/// Compares a snapshot taken before an operation with the state now. `None`
/// when nothing changed, or when the operation stopped half-way (conflicts):
/// such a state is left to Continue or Abort, not to undo.
pub fn finish(git: &Git, root: &Path, before: &RefState) -> Result<Option<UndoStep>, GitError> {
    let after = snapshot(git, root)?;
    if after.busy || before.busy {
        return Ok(None);
    }
    let mut names: Vec<&str> = before.branches.iter().chain(&after.branches).map(|b| b.name.as_str()).collect();
    names.sort_unstable();
    names.dedup();
    let changed: Vec<&str> = names.into_iter().filter(|n| branch_value(before, n) != branch_value(&after, n)).collect();
    if changed.is_empty() && before.head == after.head && before.head_oid == after.head_oid {
        return Ok(None);
    }
    let only = |state: &RefState| RefState {
        head: state.head.clone(),
        head_oid: state.head_oid.clone(),
        branches: changed
            .iter()
            .map(|n| BranchTip { name: (*n).to_owned(), oid: branch_value(state, n).map(str::to_owned) })
            .collect(),
        busy: false,
    };
    Ok(Some(UndoStep { before: only(before), after: only(&after) }))
}

fn validate(state: &RefState) -> Result<(), GitError> {
    let bad_name = |name: &str| name.is_empty() || name.starts_with('-') || name.chars().any(char::is_control);
    let bad_oid = |oid: &Option<String>| oid.as_deref().is_some_and(|o| !is_object_id(o));
    if state.head.as_deref().is_some_and(bad_name)
        || bad_oid(&state.head_oid)
        || state.branches.iter().any(|b| bad_name(&b.name) || bad_oid(&b.oid))
    {
        return Err(GitError::InvalidInput("invalid branch or commit"));
    }
    Ok(())
}

fn branch_value<'a>(state: &'a RefState, name: &str) -> Option<&'a str> {
    state.branches.iter().find(|b| b.name == name).and_then(|b| b.oid.as_deref())
}

/// Sets or deletes a branch, but only if it still has the value `old`.
fn update_branch(git: &Git, root: &Path, name: &str, new: Option<&str>, old: Option<&str>) -> Result<(), GitError> {
    let full = format!("{HEADS}{name}");
    let message = "gitmamoru: undo/redo";
    match new {
        Some(new) => {
            git.run_with(root, ["update-ref", "-m", message, &full, new, old.unwrap_or("")], RunOptions::write())?
        }
        None => {
            git.run_with(root, ["update-ref", "-m", message, "-d", &full, old.unwrap_or("")], RunOptions::write())?
        }
    };
    Ok(())
}

/// Moves the checked-out branch (or a detached HEAD) from `old` to `new`.
fn move_head(
    git: &Git,
    root: &Path,
    head: Option<&str>,
    new: Option<&str>,
    old: Option<&str>,
    mode: UndoMode,
) -> Result<(), GitError> {
    match (mode, head, new) {
        (UndoMode::Soft, Some(branch), _) => update_branch(git, root, branch, new, old),
        (UndoMode::Soft, None, Some(new)) => {
            let message = "gitmamoru: undo/redo";
            git.run_with(
                root,
                ["update-ref", "--no-deref", "-m", message, "HEAD", new, old.unwrap_or("")],
                RunOptions::write(),
            )?;
            Ok(())
        }
        (UndoMode::Mixed | UndoMode::Keep, _, Some(new)) if old.is_some() => {
            let flag = if mode == UndoMode::Keep { "--keep" } else { "--mixed" };
            git.run_with(root, ["reset", "--quiet", flag, new, "--"], RunOptions::write())?;
            Ok(())
        }
        _ => Err(GitError::InvalidInput("this step cannot be undone")),
    }
}

/// Brings the repository from `expect` to `target`. Only the refs listed in
/// `expect` are compared and only those in `target` change, plus HEAD.
pub fn restore(git: &Git, root: &Path, expect: &RefState, target: &RefState, mode: UndoMode) -> Result<(), GitError> {
    validate(expect)?;
    validate(target)?;
    let current = snapshot(git, root)?;
    if current.busy {
        return Err(GitError::Stale("an operation is in progress"));
    }
    let unchanged = current.head == expect.head
        && current.head_oid == expect.head_oid
        && expect.branches.iter().all(|b| branch_value(&current, &b.name) == b.oid.as_deref());
    if !unchanged {
        return Err(GitError::Stale("HEAD or a branch moved since the operation"));
    }

    let now = |name: &str| branch_value(&current, name);
    if current.head == target.head {
        if current.head_oid != target.head_oid {
            move_head(
                git,
                root,
                current.head.as_deref(),
                target.head_oid.as_deref(),
                current.head_oid.as_deref(),
                mode,
            )?;
        }
        for branch in target.branches.iter().filter(|b| Some(&b.name) != current.head.as_ref()) {
            update_branch(git, root, &branch.name, branch.oid.as_deref(), now(&branch.name))?;
        }
        return Ok(());
    }

    // HEAD changes branch. First the branches that are not checked out, so
    // the branch to switch to exists at the right commit; then the switch
    // (Git refuses it when local changes would be lost); then the branch
    // that was checked out until now.
    let (rest, previous): (Vec<_>, Vec<_>) =
        target.branches.iter().partition(|b| Some(&b.name) != current.head.as_ref());
    for branch in rest {
        update_branch(git, root, &branch.name, branch.oid.as_deref(), now(&branch.name))?;
    }
    match (&target.head, &target.head_oid) {
        (Some(branch), _) => {
            git.run_with(root, ["switch", "--no-guess", branch], RunOptions::write())?;
        }
        (None, Some(oid)) => {
            git.run_with(root, ["switch", "--detach", oid], RunOptions::write())?;
        }
        (None, None) => return Err(GitError::InvalidInput("this step cannot be undone")),
    }
    for branch in previous {
        update_branch(git, root, &branch.name, branch.oid.as_deref(), now(&branch.name))?;
    }
    Ok(())
}
