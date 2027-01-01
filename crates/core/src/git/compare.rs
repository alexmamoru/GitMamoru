//! Comparing branches, tags and commits (CMP-1..5, BR-5): the commits only on
//! one side, and the files that differ between the two.

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::commit::{ChangedFile, parse_files};
use super::{Git, GitError, RunOptions, is_object_id};

/// Commits listed at most per side; the totals are exact.
pub const MAX_COMMITS: usize = 1_000;
/// Files listed at most; the total is exact.
pub const MAX_FILES: usize = 5_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CompareCommit {
    pub oid: String,
    pub subject: String,
    pub author: String,
    #[ts(type = "number")]
    pub time: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Comparison {
    /// The resolved commits; `target` is `None` for the working tree.
    pub base: String,
    pub target: Option<String>,
    pub merge_base: Option<String>,
    /// Commits in `target` that are not in `base` (newest first), and the reverse.
    pub ahead: Vec<CompareCommit>,
    pub behind: Vec<CompareCommit>,
    pub ahead_total: u32,
    pub behind_total: u32,
    /// Files that differ from `base` to `target` (CMP-4).
    pub files: Vec<ChangedFile>,
    pub files_total: u32,
}

/// A commit id or the full name of a branch or tag.
fn resolve(git: &Git, root: &Path, name: &str) -> Result<String, GitError> {
    let reference = ["refs/heads/", "refs/remotes/", "refs/tags/"].iter().any(|p| name.starts_with(p));
    if !(reference || is_object_id(name) || name == "HEAD") || name.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(GitError::InvalidInput("invalid branch or commit"));
    }
    let output = git.run(root, ["rev-parse", "--verify", "--end-of-options", &format!("{name}^{{commit}}")])?;
    Ok(output.stdout_str()?.trim().to_owned())
}

fn commits(git: &Git, root: &Path, range: &str) -> Result<(Vec<CompareCommit>, u32), GitError> {
    let limit = format!("--max-count={MAX_COMMITS}");
    let output = git.run(root, ["log", "-z", "--format=%H%x00%s%x00%an%x00%at", &limit, range, "--"])?;
    let text = output.stdout_lossy();
    let fields: Vec<&str> = text.split('\0').collect();
    let mut list = Vec::new();
    for chunk in fields.chunks(4) {
        let [oid, subject, author, time] = chunk else { continue };
        let oid = oid.trim_start_matches('\n');
        if oid.is_empty() {
            continue;
        }
        list.push(CompareCommit {
            oid: oid.to_owned(),
            subject: (*subject).to_owned(),
            author: (*author).to_owned(),
            time: time.parse().map_err(|_| GitError::Unexpected("commit time"))?,
        });
    }
    let count = git.run(root, ["rev-list", "--count", range, "--"])?;
    let total = count.stdout_str()?.trim().parse().map_err(|_| GitError::Unexpected("rev-list count"))?;
    Ok((list, total))
}

/// Compares `base` with `target`, or with the working tree when `target` is
/// `None` (CMP-1, CMP-2, CMP-5).
pub fn compare(git: &Git, root: &Path, base: &str, target: Option<&str>) -> Result<Comparison, GitError> {
    let base = resolve(git, root, base)?;
    let target = target.map(|t| resolve(git, root, t)).transpose()?;
    let (ahead, ahead_total, behind, behind_total, merge_base) = match &target {
        Some(target) => {
            let (ahead, ahead_total) = commits(git, root, &format!("{base}..{target}"))?;
            let (behind, behind_total) = commits(git, root, &format!("{target}..{base}"))?;
            let merge_base = git.run_with(root, ["merge-base", &base, target], RunOptions::read().ok_codes(&[0, 1]))?;
            let merge_base = Some(merge_base.stdout_str()?.trim().to_owned()).filter(|m| !m.is_empty());
            (ahead, ahead_total, behind, behind_total, merge_base)
        }
        None => (Vec::new(), 0, Vec::new(), 0, None),
    };
    let mut args = vec!["diff", "-z", "--name-status", "-M", "--no-ext-diff", &base];
    if let Some(target) = &target {
        args.push(target);
    }
    args.push("--");
    let diff = git.run(root, args)?;
    let (files, files_total) = parse_files(&diff.stdout, MAX_FILES)?;
    Ok(Comparison { base, target, merge_base, ahead, behind, ahead_total, behind_total, files, files_total })
}
