//! Interactive rebase (MERGE-3): reorder, reword, edit, squash, fixup and
//! drop the commits of the current branch after a base commit.
//!
//! The plan is written by the application, not typed in an editor: Git's
//! sequence editor only copies the prepared todo list over Git's own, and a
//! new message for a commit is set by an `exec` line that amends it right
//! after it is picked. Squash and fixup keep Git's combined message, unless
//! the step brings a message of its own (set the same way). Conflicts
//! and `edit` stops are handled like any stopped rebase (continue, skip, abort).

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::repository::inspect;
use super::{Git, GitError, RunOptions, is_object_id};

/// A commit that the rebase would replay.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlanCommit {
    pub oid: String,
    pub subject: String,
    /// Full message, to start a reword from.
    pub message: String,
    pub author: String,
    /// Seconds since the epoch.
    #[ts(type = "number")]
    pub time: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RebaseAction {
    Pick,
    Reword,
    /// Stop after the commit so it can be changed.
    Edit,
    /// Meld into the commit above it in the list, keeping both messages.
    Squash,
    /// Meld into the commit above it, keeping only that commit's message.
    Fixup,
    Drop,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RebaseStep {
    pub oid: String,
    pub action: RebaseAction,
    /// The new message of a reworded commit, or of the commit a squash or
    /// fixup step melds into (Git's combined message without it).
    pub message: Option<String>,
}

fn full_oid(git: &Git, root: &Path, oid: &str) -> Result<String, GitError> {
    if !is_object_id(oid) {
        return Err(GitError::InvalidInput("invalid commit id"));
    }
    let output = git.run(root, ["rev-parse", "--verify", "--end-of-options", &format!("{oid}^{{commit}}")])?;
    Ok(output.stdout_str()?.trim().to_owned())
}

/// The commits after `base` up to HEAD, oldest first, in the order the rebase
/// replays them. Refused when `base` is not an ancestor of HEAD or merges are
/// in the range (replaying merges is not offered).
pub fn plan(git: &Git, root: &Path, base: &str) -> Result<Vec<PlanCommit>, GitError> {
    let base = full_oid(git, root, base)?;
    let ancestor =
        git.run_with(root, ["merge-base", "--is-ancestor", &base, "HEAD"], RunOptions::read().ok_codes(&[0, 1]))?;
    if ancestor.code != 0 {
        return Err(GitError::InvalidInput("the commit is not on the current branch"));
    }
    let range = format!("{base}..HEAD");
    let merges = git.run(root, ["rev-list", "--merges", &range])?;
    if !merges.stdout_str()?.trim().is_empty() {
        return Err(GitError::InvalidInput("merge commits follow this commit"));
    }
    let output =
        git.run(root, ["log", "--reverse", "--topo-order", "-z", "--format=%H%x00%an%x00%at%x00%B", &range, "--"])?;
    // Records "oid\0author\0time\0message" separated by NUL: four fields each.
    let text = output.stdout_lossy();
    let fields: Vec<&str> = text.split('\0').collect();
    let mut commits = Vec::new();
    for chunk in fields.chunks(4) {
        let [oid, author, time, message] = chunk else { continue };
        let oid = oid.trim_start_matches('\n');
        if oid.is_empty() {
            continue;
        }
        let message = message.trim_end().to_owned();
        commits.push(PlanCommit {
            oid: oid.to_owned(),
            subject: message.lines().next().unwrap_or_default().to_owned(),
            message,
            author: (*author).to_owned(),
            time: time.parse().map_err(|_| GitError::Unexpected("commit time"))?,
        });
    }
    Ok(commits)
}

/// Quotes a path for `sh`.
fn shell_quote(path: &Path) -> Result<String, GitError> {
    let text = path.to_str().ok_or(GitError::InvalidInput("the repository path is not valid UTF-8"))?;
    if text.contains(['\n', '\0']) {
        return Err(GitError::InvalidInput("the repository path contains a line break"));
    }
    Ok(format!("'{}'", text.replace('\'', r"'\''")))
}

fn work_dir(git: &Git, root: &Path) -> Result<PathBuf, GitError> {
    let git_dir = git.run(root, ["rev-parse", "--absolute-git-dir"])?;
    Ok(PathBuf::from(git_dir.stdout_str()?.trim_end_matches('\n')).join("gitmamoru-rebase"))
}

/// Runs the rebase of the commits after `base` with `steps`, given oldest
/// first. Every commit of the plan must appear exactly once. Returns whether
/// local changes, stashed for the rebase, could not be put back.
pub fn run(git: &Git, root: &Path, base: &str, steps: &[RebaseStep]) -> Result<bool, GitError> {
    if inspect(git, root)?.operation.is_some() {
        return Err(GitError::InvalidInput("finish the operation in progress first"));
    }
    let base = full_oid(git, root, base)?;
    let commits = plan(git, root, &base)?;
    if commits.is_empty() {
        return Err(GitError::InvalidInput("there are no commits to rebase"));
    }
    let expected: HashSet<&str> = commits.iter().map(|c| c.oid.as_str()).collect();
    let mut seen = HashSet::new();
    for step in steps {
        if !expected.contains(step.oid.as_str()) || !seen.insert(step.oid.as_str()) {
            return Err(GitError::InvalidInput("the plan does not match the branch"));
        }
    }
    if seen.len() != expected.len() {
        return Err(GitError::InvalidInput("the plan does not match the branch"));
    }
    // Squash and fixup meld into the commit kept before them.
    let mut kept = false;
    for step in steps {
        match step.action {
            RebaseAction::Squash | RebaseAction::Fixup if !kept => {
                return Err(GitError::InvalidInput("the first commit cannot be squashed"));
            }
            RebaseAction::Drop => {}
            _ => kept = true,
        }
    }

    let dir = work_dir(git, root)?;
    if dir.exists() {
        fs::remove_dir_all(&dir)?;
    }
    fs::create_dir_all(&dir)?;
    let mut todo = String::new();
    for (index, step) in steps.iter().enumerate() {
        let command = match step.action {
            RebaseAction::Pick | RebaseAction::Reword => "pick",
            RebaseAction::Edit => "edit",
            RebaseAction::Squash => "squash",
            RebaseAction::Fixup => "fixup",
            RebaseAction::Drop => "drop",
        };
        todo.push_str(&format!("{command} {}\n", step.oid));
        // A reworded commit gets its new message; so does the commit a
        // squash melds into, when the squash step brings one.
        let squashed_message =
            matches!(step.action, RebaseAction::Squash | RebaseAction::Fixup) && step.message.is_some();
        if step.action == RebaseAction::Reword || squashed_message {
            let message = step.message.as_deref().unwrap_or_default().trim();
            if message.is_empty() || message.contains('\0') {
                return Err(GitError::InvalidInput("the commit message is empty"));
            }
            let file = dir.join(format!("message-{index}"));
            fs::write(&file, format!("{message}\n"))?;
            todo.push_str(&format!(
                "exec git commit --amend --only --allow-empty --cleanup=whitespace --file={}\n",
                shell_quote(&file)?
            ));
        }
    }
    let todo_file = dir.join("todo");
    fs::write(&todo_file, todo)?;

    // The sequence editor gets Git's todo file as its last argument.
    let env =
        [("GIT_SEQUENCE_EDITOR", format!("cp -- {}", shell_quote(&todo_file)?)), ("GIT_EDITOR", "true".to_owned())];
    let output = git.run_with(
        root,
        ["rebase", "--interactive", "--autostash", "--end-of-options", &base],
        // Messages that start with `#` stay messages, not comments.
        RunOptions::write().env(&env).config(super::operations::MESSAGE_CONFIG),
    )?;
    Ok(super::operations::autostash_kept(&output.stderr))
}
