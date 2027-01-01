//! File history (HIST-1..5) and blame (BLAME-1..4).

use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::blob::FileVersion;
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
    let text = output.stdout_lossy();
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
        return blame_at(git, root, path, rev);
    }
    check_blame_size(std::fs::metadata(root.join(path))?.len())?;
    run_blame(git, root, &["--", path], None)
}

/// Line-by-line authorship of one side of a diff (DIFF-13). `old_path` is the
/// former name of a file moved by an uncommitted change. `parents` are given
/// when `version` is a tree without a commit, such as the merge result of a
/// merge request: the commits that were merged.
pub fn blame_version(
    git: &Git,
    root: &Path,
    path: &str,
    version: &FileVersion,
    old_path: Option<&str>,
    parents: &[String],
) -> Result<Blame, GitError> {
    validate_path(path)?;
    if let Some(old) = old_path {
        validate_path(old)?;
    }
    match version {
        FileVersion::Worktree => {
            let Some(old) = old_path else { return blame(git, root, path, None) };
            // Git knows only the old name: the new one is not in the index.
            let file = root.join(path);
            let meta = std::fs::symlink_metadata(&file)?;
            if !meta.is_file() {
                return Err(GitError::InvalidInput("not a regular file"));
            }
            check_blame_size(meta.len())?;
            let file = file.to_str().ok_or(GitError::InvalidInput("the path is not valid UTF-8"))?;
            run_blame(git, root, &["--contents", file, "--", old], None)
        }
        FileVersion::Index => {
            let spec = format!(":0:{path}");
            check_blame_size(blob_size(git, root, &spec)?)?;
            let content = git.run(root, ["cat-file", "blob", &spec])?.stdout;
            // Compared with HEAD; a staged rename is found through the index.
            run_blame(git, root, &["--contents", "-", "--", path], Some(&content))
        }
        FileVersion::Head => blame_at(git, root, path, "HEAD"),
        FileVersion::Commit { oid } | FileVersion::Parent { oid } if !is_object_id(oid) => {
            Err(GitError::InvalidInput("invalid commit id"))
        }
        FileVersion::Commit { oid } if !parents.is_empty() => blame_tree(git, root, path, oid, parents),
        FileVersion::Commit { oid } => blame_at(git, root, path, oid),
        FileVersion::Parent { oid } => blame_at(git, root, path, &format!("{oid}^")),
    }
}

/// Blame of a file in a tree that has no commit. Git blames only commits, so
/// the tree gets an unreferenced one, which `git gc` removes later. Its author
/// and dates are fixed: the same merge always gives the same object. Lines
/// that are in none of the parents count as not committed.
fn blame_tree(git: &Git, root: &Path, path: &str, tree: &str, parents: &[String]) -> Result<Blame, GitError> {
    let mut args = vec!["commit-tree", tree, "-m", "merge result"];
    for parent in parents {
        if !is_object_id(parent) {
            return Err(GitError::InvalidInput("invalid commit id"));
        }
        args.extend(["-p", parent]);
    }
    let env = ["AUTHOR", "COMMITTER"].map(|who| {
        [
            (format!("GIT_{who}_NAME"), "GitMamoru".to_owned()),
            (format!("GIT_{who}_EMAIL"), "gitmamoru@localhost".to_owned()),
            (format!("GIT_{who}_DATE"), "946684800 +0000".to_owned()),
        ]
    });
    let env: Vec<(&str, String)> = env.iter().flatten().map(|(k, v)| (k.as_str(), v.clone())).collect();
    let output = git.run_with(root, args, RunOptions::read().env(&env))?;
    let merge = output.stdout_str()?.trim().to_owned();
    let mut blame = blame_at(git, root, path, &merge)?;
    for commit in &mut blame.commits {
        if commit.oid == merge {
            commit.oid = "0".repeat(merge.len());
        }
    }
    Ok(blame)
}

fn blame_at(git: &Git, root: &Path, path: &str, rev: &str) -> Result<Blame, GitError> {
    check_blame_size(blob_size(git, root, &format!("{rev}:{path}"))?)?;
    run_blame(git, root, &[rev, "--", path], None)
}

fn blob_size(git: &Git, root: &Path, spec: &str) -> Result<u64, GitError> {
    let size = git.run_with(root, ["cat-file", "-s", spec], RunOptions::read())?;
    size.stdout_str()?.trim().parse().map_err(|_| GitError::Unexpected("size"))
}

fn check_blame_size(size: u64) -> Result<(), GitError> {
    if size > MAX_BLAME_BYTES {
        return Err(GitError::InvalidInput("the file is too large to blame"));
    }
    Ok(())
}

/// Without the converters a repository may set (`textconv`): only text has
/// lines to show, and looking at a file must not run programs.
fn run_blame(git: &Git, root: &Path, args: &[&str], input: Option<&[u8]>) -> Result<Blame, GitError> {
    let mut options = RunOptions::read();
    options.input = input;
    let output = git.run_with(root, ["blame", "--porcelain", "--no-textconv"].iter().chain(args), options)?;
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
