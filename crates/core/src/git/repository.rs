//! Opening and inspecting a repository (REPO-1, REPO-4..10, CONF-9 detection).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::Serialize;
use ts_rs::TS;

use super::refs;
use super::status::{self, Changes, Head, Upstream};
use super::{Git, GitError, RunOptions, rev_parse};

/// Status entries sent with a snapshot. Counts always cover all entries.
pub const STATUS_ENTRY_LIMIT: usize = 5000;

/// An operation that stopped half-way and waits for the user, possibly
/// started outside the application.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Operation {
    Merge,
    Rebase {
        step: Option<u32>,
        total: Option<u32>,
        interactive: bool,
        /// The branch being rebased (HEAD is detached meanwhile); `None` when
        /// a detached HEAD itself is rebased.
        branch: Option<String>,
    },
    /// `git am` applying patches from a mailbox.
    ApplyMailbox,
    CherryPick,
    Revert,
    Bisect,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepositoryInfo {
    /// Top of the working tree, or the Git directory of a bare repository.
    /// This canonical path identifies the repository in the application.
    pub root: String,
    pub name: String,
    pub git_dir: String,
    pub common_dir: String,
    pub is_bare: bool,
    pub is_shallow: bool,
    /// A worktree added with `git worktree add`.
    pub is_linked_worktree: bool,
    pub has_submodules: bool,
    pub uses_lfs: bool,
    pub operation: Option<Operation>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CommitSummary {
    pub oid: String,
    pub short_oid: String,
    pub author: String,
    /// Committer date, Unix seconds.
    #[ts(type = "number")]
    pub time: i64,
    pub subject: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepositorySnapshot {
    pub info: RepositoryInfo,
    pub head: Head,
    pub upstream: Option<Upstream>,
    /// `None` for bare repositories, which have no working tree.
    pub changes: Option<Changes>,
    pub last_commit: Option<CommitSummary>,
    /// Changes when a branch, tag or HEAD moves; see `GraphInfo.fingerprint`.
    pub refs_fingerprint: String,
}

/// A repository's line on the dashboard; see [`summary`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepositorySummary {
    pub is_bare: bool,
    pub operation: Option<Operation>,
    pub head: Head,
    pub upstream: Option<Upstream>,
    /// Counts only.
    pub changes: Option<Changes>,
    pub last_commit: Option<CommitSummary>,
    /// Group, organisation or user of the project the repository comes from.
    pub owner: Option<String>,
}

fn canonical_dir(path: &Path) -> Result<PathBuf, GitError> {
    if !path.is_absolute() {
        return Err(GitError::InvalidInput("the path must be absolute"));
    }
    let canonical = fs::canonicalize(path).map_err(|err| match err.kind() {
        io::ErrorKind::NotFound => GitError::PathNotFound(path.to_path_buf()),
        _ => GitError::Io(err),
    })?;
    if canonical.is_dir() { Ok(canonical) } else { Err(GitError::NotADirectory(canonical)) }
}

fn utf8_path(path: PathBuf) -> Result<String, GitError> {
    path.into_os_string().into_string().map_err(|_| GitError::InvalidInput("the path is not valid UTF-8"))
}

fn flag(value: &str) -> Result<bool, GitError> {
    match value {
        "true" => Ok(true),
        "false" => Ok(false),
        _ => Err(GitError::Unexpected("rev-parse boolean")),
    }
}

/// Finds the repository containing `path` and describes it. Read-only.
pub fn inspect(git: &Git, path: &Path) -> Result<RepositoryInfo, GitError> {
    let path = canonical_dir(path)?;
    let output = git.run(
        &path,
        [
            "rev-parse",
            "--path-format=absolute",
            "--absolute-git-dir",
            "--git-common-dir",
            "--is-bare-repository",
            "--is-shallow-repository",
            "--is-inside-git-dir",
        ],
    )?;
    // One value per line; a path containing a newline yields extra lines and is rejected.
    let lines: Vec<&str> = output.stdout_str()?.lines().collect();
    let [git_dir, common_dir, bare, shallow, inside_git_dir] = lines.as_slice() else {
        return Err(GitError::Unexpected("rev-parse"));
    };
    let is_bare = flag(bare)?;
    if flag(inside_git_dir)? && !is_bare {
        // Choosing the `.git` folder itself (a common slip in folder pickers)
        // opens the repository it belongs to. Anything deeper is refused.
        let git_dir = Path::new(git_dir);
        return match git_dir.parent() {
            Some(parent) if path == git_dir && git_dir.file_name().is_some_and(|n| n == ".git") => inspect(git, parent),
            _ => Err(GitError::InsideGitDir),
        };
    }

    let git_dir = PathBuf::from(git_dir);
    let common_dir = PathBuf::from(common_dir);
    let root = if is_bare {
        git_dir.clone()
    } else {
        let top = git.run(&path, ["rev-parse", "--show-toplevel"])?;
        PathBuf::from(top.stdout_str()?.trim_end_matches('\n'))
    };

    let has_submodules = !is_bare && root.join(".gitmodules").is_file();
    let uses_lfs = common_dir.join("lfs").is_dir()
        || (!is_bare && fs::read(root.join(".gitattributes")).is_ok_and(|a| contains(&a, b"filter=lfs")));
    let name = root.file_name().map_or_else(|| "/".to_owned(), |n| n.to_string_lossy().into_owned());

    Ok(RepositoryInfo {
        name,
        is_linked_worktree: git_dir != common_dir,
        operation: operation_in_progress(&git_dir),
        root: utf8_path(root)?,
        git_dir: utf8_path(git_dir)?,
        common_dir: utf8_path(common_dir)?,
        is_bare,
        is_shallow: flag(shallow)?,
        has_submodules,
        uses_lfs,
    })
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|window| window == needle)
}

fn read_number(path: &Path) -> Option<u32> {
    fs::read_to_string(path).ok()?.trim().parse().ok()
}

/// Detects an interrupted operation from the marker files Git leaves in the
/// (per-worktree) Git directory.
/// The branch named in a rebase's `head-name` file (`refs/heads/x` → `x`).
fn read_branch(path: &Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    text.trim().strip_prefix("refs/heads/").filter(|name| !name.is_empty()).map(str::to_owned)
}

/// The repository's own folder, of this worktree.
pub(super) fn git_dir(git: &Git, root: &Path) -> Result<PathBuf, GitError> {
    let output = git.run(root, ["rev-parse", "--absolute-git-dir"])?;
    Ok(PathBuf::from(output.stdout_str()?.trim_end_matches('\n')))
}

/// The operation in progress in the worktree at `root`, if any.
pub(super) fn current_operation(git: &Git, root: &Path) -> Result<Option<Operation>, GitError> {
    Ok(operation_in_progress(&git_dir(git, root)?))
}

pub fn operation_in_progress(git_dir: &Path) -> Option<Operation> {
    let merge_dir = git_dir.join("rebase-merge");
    if merge_dir.is_dir() {
        return Some(Operation::Rebase {
            step: read_number(&merge_dir.join("msgnum")),
            total: read_number(&merge_dir.join("end")),
            interactive: merge_dir.join("interactive").exists(),
            branch: read_branch(&merge_dir.join("head-name")),
        });
    }
    let apply_dir = git_dir.join("rebase-apply");
    if apply_dir.is_dir() {
        if apply_dir.join("applying").exists() {
            return Some(Operation::ApplyMailbox);
        }
        return Some(Operation::Rebase {
            step: read_number(&apply_dir.join("next")),
            total: read_number(&apply_dir.join("last")),
            interactive: false,
            branch: read_branch(&apply_dir.join("head-name")),
        });
    }
    [
        ("MERGE_HEAD", Operation::Merge),
        ("CHERRY_PICK_HEAD", Operation::CherryPick),
        ("REVERT_HEAD", Operation::Revert),
        ("BISECT_LOG", Operation::Bisect),
    ]
    .into_iter()
    .find(|(marker, _)| git_dir.join(marker).exists())
    .map(|(_, operation)| operation)
}

/// HEAD without reading the working tree; works for bare repositories too.
pub fn read_head(git: &Git, dir: &Path) -> Result<Head, GitError> {
    let symbolic = git.run_with(dir, ["symbolic-ref", "-q", "HEAD"], RunOptions::read().ok_codes(&[0, 1]))?;
    let oid = rev_parse(git, dir, "HEAD^{commit}")?;
    let branch = (symbolic.code == 0)
        .then(|| symbolic.stdout_str().map(|s| s.trim().trim_start_matches("refs/heads/").to_owned()))
        .transpose()?;
    match (branch, oid) {
        (Some(name), Some(oid)) => Ok(Head::Branch { name, oid }),
        (Some(name), None) => Ok(Head::Unborn { name }),
        (None, Some(oid)) => Ok(Head::Detached { oid }),
        (None, None) => Err(GitError::Unexpected("HEAD is neither a branch nor a commit")),
    }
}

fn last_commit(git: &Git, root: &Path) -> Result<CommitSummary, GitError> {
    let output =
        git.run(root, ["log", "-1", "--no-show-signature", "--format=%H%x00%h%x00%an%x00%ct%x00%s", "HEAD", "--"])?;
    let text = output.stdout_lossy();
    let mut fields = text.trim_end_matches('\n').splitn(5, '\0');
    let mut next = || fields.next().ok_or(GitError::Unexpected("log format"));
    Ok(CommitSummary {
        oid: next()?.to_owned(),
        short_oid: next()?.to_owned(),
        author: next()?.to_owned(),
        time: next()?.parse().map_err(|_| GitError::Unexpected("commit time"))?,
        subject: next()?.to_owned(),
    })
}

type State = (Head, Option<Upstream>, Option<Changes>, Option<CommitSummary>);

/// HEAD, its upstream and changes, and its commit. The working tree is read
/// when there is one and a limit of its entries is given.
fn state_of(git: &Git, info: &RepositoryInfo, entry_limit: Option<usize>) -> Result<State, GitError> {
    let root = Path::new(&info.root);
    let (head, upstream, changes) = match entry_limit {
        Some(limit) if !info.is_bare => {
            let report = status::read(git, root, limit)?;
            (report.head, report.upstream, Some(report.changes))
        }
        _ => (read_head(git, root)?, None, None),
    };
    let last_commit = match head {
        Head::Unborn { .. } => None,
        _ => Some(last_commit(git, root)?),
    };
    Ok((head, upstream, changes, last_commit))
}

/// What the dashboard shows of a repository (DASH-4). `wip` reads the working
/// tree, which is the slow part; without it there are no changes and no
/// ahead/behind counts. `owner` is left to the caller.
pub fn summary(git: &Git, path: &Path, wip: bool) -> Result<RepositorySummary, GitError> {
    let info = inspect(git, path)?;
    let (head, upstream, changes, last_commit) = state_of(git, &info, wip.then_some(0))?;
    Ok(RepositorySummary {
        is_bare: info.is_bare,
        operation: info.operation,
        head,
        upstream,
        changes,
        last_commit,
        owner: None,
    })
}

/// Everything the application shows about a repository at one moment.
/// `entry_limit` bounds the status entries returned (0 for counts only).
pub fn snapshot(git: &Git, path: &Path, entry_limit: usize) -> Result<RepositorySnapshot, GitError> {
    snapshot_with_info(git, inspect(git, path)?, entry_limit)
}

/// Like [`snapshot`] for a repository that was just inspected.
pub fn snapshot_with_info(git: &Git, info: RepositoryInfo, entry_limit: usize) -> Result<RepositorySnapshot, GitError> {
    let (head, upstream, changes, last_commit) = state_of(git, &info, Some(entry_limit))?;
    let refs_fingerprint = refs::fingerprint(git, Path::new(&info.root), &head)?;
    Ok(RepositorySnapshot { info, head, upstream, changes, last_commit, refs_fingerprint })
}
