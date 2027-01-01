//! Stashes (STASH-1..5): create, list, apply, pop and drop.
//!
//! A stash is addressed by its commit id, not by `stash@{n}`: the index moves
//! when another stash is created or dropped, the commit id does not. The id is
//! turned into the current `stash@{n}` right before each command.

use std::ffi::OsStr;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::files::write_whole;
use super::repository::git_dir;
use super::staging::pathspec_input;
use super::{FailureKind, Git, GitError, RunOptions, is_object_id, rev_parse};

/// One entry of `git stash list`, newest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct StashEntry {
    /// Position in the list: `stash@{index}`.
    pub index: u32,
    /// Commit id of the stash.
    pub oid: String,
    /// The message: the user's, or Git's "WIP on <branch>: …".
    pub message: String,
    /// Branch the stash was made on, when Git recorded it.
    pub branch: Option<String>,
    /// Seconds since the epoch.
    #[ts(type = "number")]
    pub time: i64,
}

/// What to put in a new stash.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct StashRequest {
    /// Optional message; Git writes "WIP on <branch>" without one.
    pub message: Option<String>,
    /// Also stash untracked files (STASH-2).
    pub include_untracked: bool,
    /// Only these files; all changes when empty.
    #[serde(default)]
    pub paths: Vec<String>,
}

/// Parses `git stash list --format=%gd%x00%H%x00%gs%x00%ct`.
fn parse_list(text: &str) -> Vec<StashEntry> {
    text.lines()
        .filter_map(|line| {
            let mut parts = line.split('\0');
            let selector = parts.next()?;
            let oid = parts.next()?;
            let subject = parts.next()?;
            let time = parts.next()?.trim().parse().ok()?;
            let index = selector.strip_prefix("stash@{")?.strip_suffix('}')?.parse().ok()?;
            // "On main: message" or "WIP on main: abc123 subject".
            let (branch, message) = match subject.split_once(": ") {
                Some((head, rest)) => {
                    let branch = head.strip_prefix("WIP on ").or_else(|| head.strip_prefix("On ")).map(str::to_owned);
                    let message = if head.starts_with("WIP on ") { subject.to_owned() } else { rest.to_owned() };
                    (branch, message)
                }
                None => (None, subject.to_owned()),
            };
            Some(StashEntry { index, oid: oid.to_owned(), message, branch, time })
        })
        .collect()
}

pub fn list(git: &Git, root: &Path) -> Result<Vec<StashEntry>, GitError> {
    let output = git.run_with(root, ["stash", "list", "--format=%gd%x00%H%x00%gs%x00%ct"], RunOptions::read())?;
    Ok(parse_list(&output.stdout_lossy()))
}

/// A stash as the graph shows it: the commit it was made on, and when.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GraphStash {
    pub oid: String,
    /// First parent: the commit that was checked out when the stash was made.
    pub base: String,
    pub time: i64,
    pub message: String,
}

/// Stashes for the graph, newest first.
pub fn for_graph(git: &Git, root: &Path) -> Result<Vec<GraphStash>, GitError> {
    let output = git.run_with(root, ["stash", "list", "--format=%H%x00%P%x00%ct%x00%gs"], RunOptions::read())?;
    let mut stashes: Vec<GraphStash> = output
        .stdout_str()?
        .lines()
        .filter_map(|line| {
            let mut parts = line.split('\0');
            let oid = parts.next()?.to_owned();
            let base = parts.next()?.split(' ').next()?.to_owned();
            let time = parts.next()?.trim().parse().ok()?;
            let subject = parts.next()?;
            let message = match subject.split_once(": ") {
                Some((head, rest)) if head.starts_with("On ") => rest.to_owned(),
                _ => subject.to_owned(),
            };
            Some(GraphStash { oid, base, time, message })
        })
        .collect();
    // Newest first, so each stash is placed by its time among the commits.
    stashes.sort_by_key(|s| std::cmp::Reverse(s.time));
    Ok(stashes)
}

/// The current `stash@{n}` of a stash commit.
fn selector(git: &Git, root: &Path, oid: &str) -> Result<String, GitError> {
    if !is_object_id(oid) {
        return Err(GitError::InvalidInput("invalid stash id"));
    }
    list(git, root)?
        .into_iter()
        .find(|entry| entry.oid.starts_with(oid) || oid.starts_with(&entry.oid))
        .map(|entry| format!("stash@{{{}}}", entry.index))
        .ok_or(GitError::InvalidInput("the stash no longer exists"))
}

/// The old name of a file whose move is staged is neither in the index nor on
/// disk, so `git stash` does not accept it, and without it the stash would
/// hold half of the move. The files are unstaged first then.
fn restore_moved_from(git: &Git, root: &Path, paths: &[String]) -> Result<(), GitError> {
    pathspec_input(paths)?; // validates the paths
    let known = git.run_with(
        root,
        ["ls-files", "-z", "--cached", "--others", "--"].into_iter().chain(paths.iter().map(String::as_str)),
        RunOptions::read(),
    )?;
    let known: std::collections::HashSet<&[u8]> = known.stdout.split(|b| *b == 0).collect();
    // The new names too: staged, they would come back as added files next to
    // an unstaged deletion. `git stash pop` unstages changes anyway.
    if paths.iter().all(|p| known.contains(p.as_bytes())) { Ok(()) } else { super::staging::unstage(git, root, paths) }
}

/// Stashes the local changes (STASH-1, STASH-2); only `paths` when given.
pub fn push(git: &Git, root: &Path, request: &StashRequest) -> Result<(), GitError> {
    let mut args: Vec<String> = vec!["stash".into(), "push".into()];
    if request.include_untracked {
        args.push("--include-untracked".into());
    }
    let message = request.message.as_deref().map(str::trim).filter(|m| !m.is_empty());
    if let Some(message) = message {
        if message.contains('\0') {
            return Err(GitError::InvalidInput("invalid stash message"));
        }
        args.push("--message".into());
        args.push(message.to_owned());
    }
    // With GIT_LITERAL_PATHSPECS, `stash --include-untracked` saves untracked
    // files but leaves them on disk (Git's internal clean gets a literal ":/").
    // Turn it off here and mark each path literal with `:(literal)` instead.
    let env = [("GIT_LITERAL_PATHSPECS", "0".to_owned())];
    if request.paths.is_empty() {
        git.run_with(root, args, RunOptions::write().env(&env))?;
    } else {
        restore_moved_from(git, root, &request.paths)?;
        let mut input = Vec::new();
        for path in &request.paths {
            input.extend_from_slice(b":(literal)");
            input.extend_from_slice(path.as_bytes());
            input.push(0);
        }
        args.extend(["--pathspec-from-file=-".into(), "--pathspec-file-nul".into()]);
        git.run_with(root, args, RunOptions::write().env(&env).input(&input))?;
    }
    Ok(())
}

/// Runs `git stash apply` or `pop` so that a refusal changes nothing, which
/// Git alone does not promise: with `--index` it first unstages what is staged,
/// and it creates the untracked files of the stash even when it refuses the
/// others, or the other way round.
fn restore(git: &Git, root: &Path, oid: &str, args: &[&str], index: bool) -> Result<(), GitError> {
    let untracked = untracked_files(git, root, oid)?;
    let in_the_way: Vec<String> = untracked
        .iter()
        .filter(|path| path.symlink_metadata().is_ok())
        .map(|path| format!("\t{}", path.strip_prefix(root).unwrap_or(path).display()))
        .collect();
    if !in_the_way.is_empty() {
        return Err(GitError::Failed {
            command: "stash".into(),
            code: None,
            stderr: format!(
                "error: The following untracked working tree files would be overwritten by merge:\n{}",
                in_the_way.join("\n")
            ),
        });
    }
    let file = git_dir(git, root)?.join("index");
    let before = if index { std::fs::read(&file).ok() } else { None };
    let result = git.run_with(root, args, RunOptions::write());
    if let Err(error) = &result
        && error.failure_kind() != Some(FailureKind::Conflict)
    {
        if let Some(before) = before {
            write_whole(&file, &before)?;
        }
        // None of them was there before, and the stash still has them.
        for path in &untracked {
            let _ = std::fs::remove_file(path);
        }
    }
    result.map(|_| ())
}

/// The untracked files a stash holds: those of its third parent.
fn untracked_files(git: &Git, root: &Path, oid: &str) -> Result<Vec<PathBuf>, GitError> {
    let Some(parent) = rev_parse(git, root, &format!("{oid}^3"))? else { return Ok(Vec::new()) };
    let files = git.run(root, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", &parent])?;
    let names = files.stdout.split(|byte| *byte == 0).filter(|name| !name.is_empty());
    Ok(names.map(|name| root.join(OsStr::from_bytes(name))).collect())
}

/// Applies a stash and keeps it. `index` also restores what was staged.
pub fn apply(git: &Git, root: &Path, oid: &str, index: bool) -> Result<(), GitError> {
    let selector = selector(git, root, oid)?;
    let mut args = vec!["stash", "apply"];
    if index {
        args.push("--index");
    }
    args.push(&selector);
    restore(git, root, oid, &args, index)
}

/// Applies a stash and drops it. On conflicts Git keeps the stash (STASH-5).
pub fn pop(git: &Git, root: &Path, oid: &str, index: bool) -> Result<(), GitError> {
    let selector = selector(git, root, oid)?;
    let mut args = vec!["stash", "pop"];
    if index {
        args.push("--index");
    }
    args.push(&selector);
    restore(git, root, oid, &args, index)
}

/// Deletes a stash. The UI asks first (STASH-5).
pub fn drop(git: &Git, root: &Path, oid: &str) -> Result<(), GitError> {
    let selector = selector(git, root, oid)?;
    git.run_with(root, ["stash", "drop", &selector], RunOptions::write())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_list() {
        let text = "stash@{0}\0aaa111\0On main: my work\x001700000000\n\
                    stash@{1}\0bbb222\0WIP on feature/x: 123abc subject\x001600000000\n";
        let entries = parse_list(text);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].message, "my work");
        assert_eq!(entries[0].branch.as_deref(), Some("main"));
        assert_eq!(entries[1].index, 1);
        assert_eq!(entries[1].branch.as_deref(), Some("feature/x"));
        assert_eq!(entries[1].message, "WIP on feature/x: 123abc subject");
    }
}
