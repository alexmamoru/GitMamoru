//! File history (HIST-1..5) and blame (BLAME-1..4).

use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::staging::validate_path;
use super::{Git, GitError, RunOptions, is_object_id};

/// Commits listed at most in a file history.
pub const MAX_HISTORY: usize = 5_000;
/// Files larger than this are not blamed (BLAME-4).
pub const MAX_BLAME_BYTES: u64 = 4 * 1024 * 1024;

/// A commit that changed the file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FileCommit {
    pub oid: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    #[ts(type = "number")]
    pub time: i64,
    pub subject: String,
    /// The file's path in this commit.
    pub path: String,
    /// The path in the parent when the commit renamed or copied the file.
    pub old_path: Option<String>,
    /// `A`, `M`, `D`, `R`, `C`, `T`, or empty for a merge without its own change.
    pub status: String,
}

/// The commits that changed `path`, newest first, following renames (HIST-1, HIST-2).
pub fn file_history(git: &Git, root: &Path, path: &str) -> Result<Vec<FileCommit>, GitError> {
    validate_path(path)?;
    let limit = format!("--max-count={MAX_HISTORY}");
    let output = git.run(
        root,
        [
            "log",
            "--follow",
            "--name-status",
            "-z",
            "--format=%x1e%H%x00%P%x00%an%x00%ae%x00%at%x00%s",
            &limit,
            "--",
            path,
        ],
    )?;
    let text = output.stdout_str()?;
    let mut commits = Vec::new();
    // The file's name at the newer side of the commit being read.
    let mut current = path.to_owned();
    for record in text.split('\u{1e}').filter(|r| !r.is_empty()) {
        let fields: Vec<&str> = record.split('\0').collect();
        let [oid, parents, author, email, time, subject, rest @ ..] = fields.as_slice() else {
            continue;
        };
        if !is_object_id(oid) {
            continue;
        }
        let mut changes = rest.iter().map(|f| f.trim_start_matches('\n')).filter(|f| !f.is_empty());
        let status = changes.next().unwrap_or_default();
        let kind = status.chars().next().map(String::from).unwrap_or_default();
        let (old_path, file) = match kind.as_str() {
            "R" | "C" => {
                let old = changes.next().unwrap_or_default().to_owned();
                let new = changes.next().unwrap_or_default().to_owned();
                (Some(old), new)
            }
            "" => (None, current.clone()),
            _ => (None, changes.next().unwrap_or(&current).to_owned()),
        };
        if kind == "R" {
            if let Some(old) = &old_path {
                current.clone_from(old);
            }
        } else {
            current.clone_from(&file);
        }
        commits.push(FileCommit {
            oid: (*oid).to_owned(),
            parents: parents.split(' ').filter(|p| !p.is_empty()).map(str::to_owned).collect(),
            author: (*author).to_owned(),
            email: (*email).to_owned(),
            time: time.parse().map_err(|_| GitError::Unexpected("commit time"))?,
            subject: (*subject).to_owned(),
            path: file,
            old_path,
            status: kind,
        });
    }
    Ok(commits)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BlameCommit {
    /// All zeros for lines not committed yet.
    pub oid: String,
    pub author: String,
    pub email: String,
    #[ts(type = "number")]
    pub time: i64,
    pub summary: String,
    /// The file's path in that commit (BLAME-4: renames).
    pub path: String,
    /// The commit before it that touched the file, and the path there.
    pub previous: Option<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BlameLine {
    /// Index into `Blame::commits`.
    pub commit: u32,
    /// Line number in that commit's version.
    pub original: u32,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Blame {
    pub commits: Vec<BlameCommit>,
    pub lines: Vec<BlameLine>,
}

/// Line-by-line authorship of `path` at `rev`, or of the working tree file
/// when `rev` is `None` (BLAME-1). Renames are followed by Git; binary and
/// very large files are refused (BLAME-4).
pub fn blame(git: &Git, root: &Path, path: &str, rev: Option<&str>) -> Result<Blame, GitError> {
    validate_path(path)?;
    if let Some(rev) = rev {
        if !is_object_id(rev) {
            return Err(GitError::InvalidInput("invalid commit id"));
        }
        let spec = format!("{rev}:{path}");
        let size = git.run_with(root, ["cat-file", "-s", &spec], RunOptions::read())?;
        let size: u64 = size.stdout_str()?.trim().parse().map_err(|_| GitError::Unexpected("size"))?;
        if size > MAX_BLAME_BYTES {
            return Err(GitError::InvalidInput("the file is too large to blame"));
        }
    } else {
        let meta = std::fs::metadata(root.join(path))?;
        if meta.len() > MAX_BLAME_BYTES {
            return Err(GitError::InvalidInput("the file is too large to blame"));
        }
    }
    let mut args = vec!["blame", "--porcelain"];
    if let Some(rev) = rev {
        args.push(rev);
    }
    args.extend(["--", path]);
    let output = git.run(root, args)?;
    let text = String::from_utf8_lossy(&output.stdout);
    if text.contains('\0') {
        return Err(GitError::InvalidInput("binary files cannot be blamed"));
    }
    parse_blame(&text)
}

fn parse_blame(text: &str) -> Result<Blame, GitError> {
    let mut commits: Vec<BlameCommit> = Vec::new();
    let mut index: HashMap<String, u32> = HashMap::new();
    let mut lines = Vec::new();
    let mut current: Option<(u32, u32)> = None;
    for line in text.lines() {
        if let Some(content) = line.strip_prefix('\t') {
            let (commit, original) = current.ok_or(GitError::Unexpected("blame"))?;
            lines.push(BlameLine { commit, original, text: content.to_owned() });
            continue;
        }
        let mut parts = line.split(' ');
        let first = parts.next().unwrap_or_default();
        if first.len() >= 40 && is_object_id(first) {
            let original = parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
            let id = *index.entry(first.to_owned()).or_insert_with(|| {
                commits.push(BlameCommit {
                    oid: first.to_owned(),
                    author: String::new(),
                    email: String::new(),
                    time: 0,
                    summary: String::new(),
                    path: String::new(),
                    previous: None,
                });
                u32::try_from(commits.len() - 1).unwrap_or(u32::MAX)
            });
            current = Some((id, original));
            continue;
        }
        let Some((id, _)) = current else { continue };
        let Some(commit) = commits.get_mut(id as usize) else { continue };
        let value = line.split_once(' ').map_or("", |(_, v)| v);
        match first {
            "author" => commit.author = value.to_owned(),
            "author-mail" => commit.email = value.trim_matches(['<', '>']).to_owned(),
            "author-time" => commit.time = value.parse().unwrap_or(0),
            "summary" => commit.summary = value.to_owned(),
            "filename" => commit.path = value.to_owned(),
            "previous" => {
                commit.previous = value.split_once(' ').map(|(oid, path)| (oid.to_owned(), path.to_owned()));
            }
            _ => {}
        }
    }
    Ok(Blame { commits, lines })
}

/// The content of `path` at `rev`, for opening a historical version (HIST-3).
pub fn file_at(git: &Git, root: &Path, rev: &str, path: &str) -> Result<Vec<u8>, GitError> {
    validate_path(path)?;
    if !is_object_id(rev) {
        return Err(GitError::InvalidInput("invalid commit id"));
    }
    Ok(git.run(root, ["cat-file", "blob", &format!("{rev}:{path}")])?.stdout)
}

/// Which of these commits are in the repository (a merge request's commits
/// may not have been fetched yet). Anything that is not a commit id is `false`.
pub fn commits_present(git: &Git, root: &Path, oids: &[String]) -> Result<Vec<bool>, GitError> {
    oids.iter()
        .map(|oid| {
            if !is_object_id(oid) {
                return Ok(false);
            }
            let spec = format!("{oid}^{{commit}}");
            let found = git.run_with(root, ["cat-file", "-e", &spec], RunOptions::read().ok_codes(&[0, 1, 128]))?;
            Ok(found.code == 0)
        })
        .collect()
}
