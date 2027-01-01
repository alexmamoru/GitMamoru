//! Worktree manager (WT-1..6): list, create, remove and prune the linked
//! worktrees of a repository. Git's own rules apply: a branch checked out in
//! one worktree cannot be checked out in another, and a worktree with
//! uncommitted work is never removed (no `--force`).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::init::validate_branch_name;
use super::{Git, GitError, RunOptions, is_object_id};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Worktree {
    pub path: String,
    /// The checked-out commit; `None` before the first commit.
    pub head: Option<String>,
    /// The checked-out branch (short name); `None` when detached.
    pub branch: Option<String>,
    /// The main worktree (the repository folder itself).
    pub main: bool,
    pub bare: bool,
    /// The worktree this repository view is open in.
    pub current: bool,
    /// Locked with `git worktree lock`, with the reason when one was given.
    pub locked: Option<String>,
    /// The folder is gone; `git worktree prune` removes the entry.
    pub prunable: bool,
    /// Files with uncommitted changes, untracked ones included; `None` when
    /// unknown (missing or bare).
    pub changes: Option<u32>,
    /// Of those, new files (untracked or added); the rest are modified,
    /// deleted or renamed (AGENT-1).
    pub added: Option<u32>,
}

/// How a new worktree gets its branch.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase", tag = "kind")]
#[ts(export)]
pub enum WorktreeBranch {
    /// An existing local branch not checked out anywhere else.
    Existing { name: String },
    /// A new branch starting at `start` (a commit or a full ref name).
    New { name: String, start: String },
}

fn same_dir(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

/// Exit code of Git for an unknown option: `worktree list -z` needs Git 2.36.
const USAGE: i32 = 129;

/// All worktrees, the main one first, with their changes.
pub fn list(git: &Git, root: &Path) -> Result<Vec<Worktree>, GitError> {
    let mut worktrees = without_changes(git, root)?;
    read_changes(git, &mut worktrees)?;
    Ok(worktrees)
}

/// All worktrees, the main one first; their changes are not read.
pub fn without_changes(git: &Git, root: &Path) -> Result<Vec<Worktree>, GitError> {
    let mut output =
        git.run_with(root, ["worktree", "list", "--porcelain", "-z"], RunOptions::read().ok_codes(&[0, USAGE]))?;
    let mut separator = '\0';
    if output.code == USAGE {
        output = git.run(root, ["worktree", "list", "--porcelain"])?;
        separator = '\n';
    }
    let text = output.stdout_str()?;
    let mut worktrees = Vec::new();
    // Records are separated by an empty field; each field is "key value".
    let mut current: Option<Worktree> = None;
    for field in text.split(separator) {
        if field.is_empty() {
            if let Some(done) = current.take() {
                worktrees.push(done);
            }
            continue;
        }
        let (key, value) = field.split_once(' ').unwrap_or((field, ""));
        if key == "worktree" {
            if let Some(done) = current.take() {
                worktrees.push(done);
            }
            current = Some(Worktree {
                path: value.to_owned(),
                head: None,
                branch: None,
                main: worktrees.is_empty(),
                bare: false,
                current: same_dir(Path::new(value), root),
                locked: None,
                prunable: false,
                changes: None,
                added: None,
            });
            continue;
        }
        let Some(entry) = current.as_mut() else { continue };
        match key {
            "HEAD" if is_object_id(value) && value.bytes().any(|b| b != b'0') => entry.head = Some(value.to_owned()),
            "branch" => entry.branch = Some(value.strip_prefix("refs/heads/").unwrap_or(value).to_owned()),
            "bare" => entry.bare = true,
            "locked" => entry.locked = Some(value.to_owned()),
            "prunable" => entry.prunable = true,
            _ => {}
        }
    }
    if let Some(done) = current.take() {
        worktrees.push(done);
    }
    Ok(worktrees)
}

/// Worktrees whose changes are read at the same time.
const AT_ONCE: usize = 4;

/// Counts the changes of each worktree, several at a time: one status after
/// another takes long in a large repository with many worktrees.
pub fn read_changes(git: &Git, worktrees: &mut [Worktree]) -> Result<(), GitError> {
    let share = worktrees.len().div_ceil(AT_ONCE).max(1);
    std::thread::scope(|scope| {
        let parts: Vec<_> = worktrees
            .chunks_mut(share)
            .map(|part| scope.spawn(|| part.iter_mut().try_for_each(|worktree| read_changes_of(git, worktree))))
            .collect();
        parts.into_iter().try_for_each(|part| part.join().unwrap_or(Ok(())))
    })
}

fn read_changes_of(git: &Git, worktree: &mut Worktree) -> Result<(), GitError> {
    if worktree.bare || worktree.prunable || !Path::new(&worktree.path).is_dir() {
        return Ok(());
    }
    let status = git.run_with(
        Path::new(&worktree.path),
        ["status", "--porcelain", "-z", "--untracked-files=normal"],
        RunOptions::read().ok_codes(&[0, 128]),
    )?;
    if status.code == 0 {
        let (total, added) = count_changes(&status.stdout);
        worktree.changes = Some(total);
        worktree.added = Some(added);
    }
    Ok(())
}

/// Files in `git status --porcelain -z` output, and how many of them are new
/// (untracked or added). A rename or copy is followed by its old path as a
/// separate record, which is not counted.
fn count_changes(output: &[u8]) -> (u32, u32) {
    let mut count = 0u32;
    let mut added = 0u32;
    let mut records = output.split(|b| *b == 0).filter(|r| !r.is_empty());
    while let Some(record) = records.next() {
        count = count.saturating_add(1);
        if record.starts_with(b"??") || record.first() == Some(&b'A') {
            added = added.saturating_add(1);
        }
        if record.first().is_some_and(|x| *x == b'R' || *x == b'C') {
            records.next();
        }
    }
    (count, added)
}

/// A folder for a new worktree: absolute, and missing or empty.
fn validate_target(path: &str) -> Result<PathBuf, GitError> {
    let target = PathBuf::from(path);
    if !target.is_absolute() || path.contains(['\0', '\n']) {
        return Err(GitError::InvalidInput("the worktree folder must be an absolute path"));
    }
    if target.exists() {
        let empty = target.read_dir().map(|mut entries| entries.next().is_none()).unwrap_or(false);
        if !empty {
            return Err(GitError::DestinationNotEmpty(target));
        }
    }
    Ok(target)
}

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

/// Creates a worktree at `path` (WT-2). Git refuses a branch that is checked
/// out in another worktree (WT-5).
pub fn add(git: &Git, root: &Path, path: &str, branch: &WorktreeBranch) -> Result<(), GitError> {
    let target = validate_target(path)?;
    let target = target.to_str().ok_or(GitError::InvalidInput("the path is not valid UTF-8"))?;
    match branch {
        WorktreeBranch::Existing { name } => {
            validate_branch_name(git, name)?;
            git.run_with(root, ["worktree", "add", "--end-of-options", target, name], RunOptions::write())?;
        }
        WorktreeBranch::New { name, start } => {
            validate_branch_name(git, name)?;
            validate_start(start)?;
            git.run_with(
                root,
                ["worktree", "add", "--no-track", "-b", name, "--end-of-options", target, start],
                RunOptions::write(),
            )?;
        }
    }
    Ok(())
}

/// Removes a linked worktree (WT-3). Git refuses when it has uncommitted or
/// untracked files, or is locked; nothing is forced (WT-6). The branch stays.
pub fn remove(git: &Git, root: &Path, path: &str) -> Result<(), GitError> {
    let worktrees = list(git, root)?;
    let found = worktrees.iter().find(|w| w.path == path).ok_or(GitError::InvalidInput("no such worktree"))?;
    if found.main {
        return Err(GitError::InvalidInput("the main worktree cannot be removed"));
    }
    if found.current {
        return Err(GitError::InvalidInput("the worktree is open here; open another one first"));
    }
    git.run_with(root, ["worktree", "remove", "--end-of-options", path], RunOptions::write())?;
    Ok(())
}

/// Forgets worktrees whose folders are gone.
pub fn prune(git: &Git, root: &Path) -> Result<(), GitError> {
    git.run_with(root, ["worktree", "prune"], RunOptions::write())?;
    Ok(())
}
