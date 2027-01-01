//! Working tree status from `git status --porcelain=v2 -z` (REPO-6, STAGE-1).

use std::collections::{HashMap, HashSet};
use std::os::unix::fs::MetadataExt;
use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::{Git, GitError, RunOptions};

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum Head {
    Branch {
        name: String,
        oid: String,
    },
    Detached {
        oid: String,
    },
    /// A branch without commits yet, e.g. right after `git init`.
    Unborn {
        name: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Upstream {
    pub name: String,
    pub ahead: u32,
    pub behind: u32,
    /// The upstream is configured but the remote branch no longer exists.
    pub gone: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ChangeKind {
    Modified,
    TypeChanged,
    Added,
    Deleted,
    Renamed,
    Copied,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct StatusEntry {
    pub path: String,
    /// Source path of a rename or copy.
    pub orig_path: Option<String>,
    /// Change between HEAD and the index (staged).
    pub index: Option<ChangeKind>,
    /// Change between the index and the working tree (unstaged).
    pub worktree: Option<ChangeKind>,
    /// Two-letter conflict code such as `UU` or `AA` for unmerged paths.
    pub conflict: Option<String>,
    pub untracked: bool,
    pub submodule: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Changes {
    /// At most the requested number of entries, in Git's order.
    pub entries: Vec<StatusEntry>,
    /// Number of entries before truncation.
    pub total: u32,
    pub staged: u32,
    pub unstaged: u32,
    pub untracked: u32,
    pub conflicted: u32,
    /// Each entry counted once by what happens to the file, staged or not.
    /// Conflicted files are in none of these.
    pub modified: u32,
    /// New files, untracked ones included.
    pub added: u32,
    pub deleted: u32,
    /// Another one when a shown file changed again, though its entry says
    /// the same: who shows its content reads it again then.
    pub stamp: String,
}

/// From what Git said (with the ids of staged contents) and the times and
/// sizes of the files.
fn stamp(root: &Path, output: &[u8], entries: &[StatusEntry]) -> String {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hasher = DefaultHasher::new();
    output.hash(&mut hasher);
    for entry in entries {
        if entry.submodule || entry.path.ends_with('/') {
            // A repository inside: its changes are not seen from outside.
            std::time::SystemTime::now().hash(&mut hasher);
        } else if let Ok(file) = std::fs::symlink_metadata(root.join(&entry.path)) {
            (file.mtime(), file.mtime_nsec(), file.ctime(), file.ctime_nsec(), file.size()).hash(&mut hasher);
        }
    }
    format!("{:016x}", hasher.finish())
}

impl Changes {
    /// Counts all `entries` and keeps the first `limit` of them.
    fn of(mut entries: Vec<StatusEntry>, limit: usize) -> Self {
        let mut changes = Self::default();
        for entry in &entries {
            changes.total += 1;
            changes.staged += u32::from(entry.index.is_some());
            changes.unstaged += u32::from(entry.worktree.is_some());
            changes.untracked += u32::from(entry.untracked);
            changes.conflicted += u32::from(entry.conflict.is_some());
            if entry.conflict.is_none() {
                let is = |kind| entry.index == Some(kind) || entry.worktree == Some(kind);
                if is(ChangeKind::Deleted) {
                    changes.deleted += 1;
                } else if entry.untracked || is(ChangeKind::Added) {
                    changes.added += 1;
                } else {
                    changes.modified += 1;
                }
            }
        }
        entries.truncate(limit);
        changes.entries = entries;
        changes
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StatusReport {
    pub head: Head,
    pub upstream: Option<Upstream>,
    pub changes: Changes,
}

const STATUS: [&str; 5] = ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"];

/// With more new files than this, moved ones are not looked for.
const MAX_MOVED: usize = 5000;

/// Reads the status of the working tree at `root`, keeping at most
/// `entry_limit` entries (counts always cover all of them). A file moved
/// without telling Git is one renamed file, not a deleted and a new one.
pub fn read(git: &Git, root: &Path, entry_limit: usize) -> Result<StatusReport, GitError> {
    let output = git.run(root, STATUS)?.stdout;
    let mut report = parse(&output, usize::MAX)?;
    let gone = report.changes.entries.iter().any(is_gone);
    let new = report.changes.entries.iter().filter(|e| e.untracked).count();
    // Without the answer the files are shown as Git lists them, which is right too.
    if gone
        && (1..=MAX_MOVED).contains(&new)
        && let Ok(moves) = moved_files(git, root, &report.changes.entries)
    {
        pair_moved(&mut report.changes.entries, &moves);
    }
    report.changes = Changes::of(report.changes.entries, entry_limit);
    report.changes.stamp = stamp(root, &output, &report.changes.entries);
    Ok(report)
}

/// The status exactly as Git gives it, with every entry.
pub fn read_plain(git: &Git, root: &Path) -> Result<StatusReport, GitError> {
    parse(&git.run(root, STATUS)?.stdout, usize::MAX)
}

/// Deleted from the working tree only.
fn is_gone(entry: &StatusEntry) -> bool {
    entry.worktree == Some(ChangeKind::Deleted) && entry.index.is_none()
}

/// Files moved in the working tree, as (from, to). Git pairs a deleted file
/// only with one its index knows, never with an untracked one. So the
/// untracked files are announced in a copy of the index, and Git is asked
/// about that; the repository's own index is not touched. Git's settings for
/// renames (`status.renames`, limits, similarity) apply.
fn moved_files(git: &Git, root: &Path, entries: &[StatusEntry]) -> Result<Vec<(String, String)>, GitError> {
    let index = git.run(root, ["rev-parse", "--path-format=absolute", "--git-path", "index"])?;
    let index = Path::new(index.stdout_str()?.trim_end_matches('\n')).to_path_buf();
    let folder = tempfile::Builder::new().prefix("gitmamoru-index-").tempdir()?;
    let copy = folder.path().join("index");
    std::fs::copy(&index, &copy)?;
    // Git compares the index's own time with those of the files to notice a
    // change made in the same moment.
    let modified = std::fs::metadata(&index)?.modified()?;
    std::fs::File::options().write(true).open(&copy)?.set_modified(modified)?;

    let env = [("GIT_INDEX_FILE", copy.to_string_lossy().into_owned())];
    let mut paths = Vec::new();
    for entry in entries.iter().filter(|e| e.untracked) {
        paths.extend_from_slice(entry.path.as_bytes());
        paths.push(0);
    }
    let add = ["add", "--intent-to-add", "--pathspec-from-file=-", "--pathspec-file-nul"];
    git.run_with(root, add, RunOptions::read().env(&env).input(&paths))?;
    let output = git.run_with(root, STATUS, RunOptions::read().env(&env))?;
    Ok(parse(&output.stdout, usize::MAX)?
        .changes
        .entries
        .into_iter()
        .filter(|e| e.index.is_none() && e.worktree == Some(ChangeKind::Renamed))
        .filter_map(|e| Some((e.orig_path?, e.path)))
        .collect())
}

/// Puts one renamed entry in the place of each pair of a deleted and an
/// untracked file.
fn pair_moved(entries: &mut Vec<StatusEntry>, moves: &[(String, String)]) {
    let gone: HashSet<String> = entries.iter().filter(|e| is_gone(e)).map(|e| e.path.clone()).collect();
    let mut from: HashMap<&str, &str> =
        moves.iter().filter(|(old, _)| gone.contains(old)).map(|(old, new)| (new.as_str(), old.as_str())).collect();
    let mut paired = HashSet::new();
    for entry in entries.iter_mut().filter(|e| e.untracked) {
        if let Some(old) = from.remove(entry.path.as_str()) {
            entry.untracked = false;
            entry.worktree = Some(ChangeKind::Renamed);
            entry.orig_path = Some(old.to_owned());
            paired.insert(old);
        }
    }
    entries.retain(|e| !(is_gone(e) && paired.contains(e.path.as_str())));
}

fn change(code: u8) -> Result<Option<ChangeKind>, GitError> {
    Ok(Some(match code {
        b'.' => return Ok(None),
        b'M' => ChangeKind::Modified,
        b'T' => ChangeKind::TypeChanged,
        b'A' => ChangeKind::Added,
        b'D' => ChangeKind::Deleted,
        b'R' => ChangeKind::Renamed,
        b'C' => ChangeKind::Copied,
        _ => return Err(GitError::Unexpected("unknown status code")),
    }))
}

fn text(bytes: &[u8]) -> String {
    // Paths that are not UTF-8 are shown with replacement characters.
    String::from_utf8_lossy(bytes).into_owned()
}

/// Splits `record` into `n` space-separated fields; the last one (a path) may contain spaces.
fn fields(record: &[u8], n: usize) -> Result<Vec<&[u8]>, GitError> {
    let parts: Vec<&[u8]> = record.splitn(n, |b| *b == b' ').collect();
    if parts.len() == n { Ok(parts) } else { Err(GitError::Unexpected("truncated status record")) }
}

fn xy(field: &[u8]) -> Result<(u8, u8), GitError> {
    match field {
        [x, y] => Ok((*x, *y)),
        _ => Err(GitError::Unexpected("bad status code field")),
    }
}

pub fn parse(output: &[u8], entry_limit: usize) -> Result<StatusReport, GitError> {
    let mut oid = None;
    let mut branch = None;
    let mut upstream_name = None;
    let mut ahead_behind = None;
    let mut entries = Vec::new();

    let mut records = output.split(|b| *b == 0).filter(|r| !r.is_empty());
    while let Some(record) = records.next() {
        let entry = match record.first() {
            Some(b'#') => {
                let header = text(record);
                if let Some(v) = header.strip_prefix("# branch.oid ") {
                    oid = Some(v.to_owned());
                } else if let Some(v) = header.strip_prefix("# branch.head ") {
                    branch = Some(v.to_owned());
                } else if let Some(v) = header.strip_prefix("# branch.upstream ") {
                    upstream_name = Some(v.to_owned());
                } else if let Some(v) = header.strip_prefix("# branch.ab ") {
                    let (a, b) = v.split_once(' ').ok_or(GitError::Unexpected("branch.ab"))?;
                    let ahead = a.trim_start_matches('+').parse().map_err(|_| GitError::Unexpected("branch.ab"))?;
                    let behind = b.trim_start_matches('-').parse().map_err(|_| GitError::Unexpected("branch.ab"))?;
                    ahead_behind = Some((ahead, behind));
                }
                continue;
            }
            Some(b'1') => {
                let f = fields(record, 9)?;
                let (x, y) = xy(f[1])?;
                StatusEntry {
                    path: text(f[8]),
                    orig_path: None,
                    index: change(x)?,
                    worktree: change(y)?,
                    conflict: None,
                    untracked: false,
                    submodule: f[2].starts_with(b"S"),
                }
            }
            Some(b'2') => {
                let f = fields(record, 10)?;
                let (x, y) = xy(f[1])?;
                // With -z the source path is the next NUL-separated field.
                let orig = records.next().ok_or(GitError::Unexpected("rename without source path"))?;
                StatusEntry {
                    path: text(f[9]),
                    orig_path: Some(text(orig)),
                    index: change(x)?,
                    worktree: change(y)?,
                    conflict: None,
                    untracked: false,
                    submodule: f[2].starts_with(b"S"),
                }
            }
            Some(b'u') => {
                let f = fields(record, 11)?;
                StatusEntry {
                    path: text(f[10]),
                    orig_path: None,
                    index: None,
                    worktree: None,
                    conflict: Some(text(f[1])),
                    untracked: false,
                    submodule: f[2].starts_with(b"S"),
                }
            }
            Some(b'?') => StatusEntry {
                path: text(record.get(2..).ok_or(GitError::Unexpected("untracked record"))?),
                orig_path: None,
                index: None,
                worktree: None,
                conflict: None,
                untracked: true,
                submodule: false,
            },
            // Ignored files are not requested; anything else is unknown.
            Some(b'!') => continue,
            _ => return Err(GitError::Unexpected("unknown status record")),
        };

        entries.push(entry);
    }

    let oid = oid.ok_or(GitError::Unexpected("missing branch.oid"))?;
    let branch = branch.ok_or(GitError::Unexpected("missing branch.head"))?;
    let head = match (oid.as_str(), branch.as_str()) {
        ("(initial)", name) => Head::Unborn { name: name.to_owned() },
        (oid, "(detached)") => Head::Detached { oid: oid.to_owned() },
        (oid, name) => Head::Branch { name: name.to_owned(), oid: oid.to_owned() },
    };
    let upstream = upstream_name.map(|name| {
        let (ahead, behind) = ahead_behind.unwrap_or((0, 0));
        Upstream { name, ahead, behind, gone: ahead_behind.is_none() }
    });
    Ok(StatusReport { head, upstream, changes: Changes::of(entries, entry_limit) })
}

#[cfg(test)]
mod tests {
    use super::*;

    const OID: &str = "1111111111111111111111111111111111111111";

    fn record(parts: &[&str]) -> Vec<u8> {
        let mut out = Vec::new();
        for part in parts {
            out.extend_from_slice(part.as_bytes());
            out.push(0);
        }
        out
    }

    #[test]
    fn parses_branch_headers_and_entries() {
        let input = record(&[
            &format!("# branch.oid {OID}"),
            "# branch.head main",
            "# branch.upstream origin/main",
            "# branch.ab +2 -1",
            "1 M. N... 100644 100644 100644 aaa bbb src/a file.rs",
            "1 .D N... 100644 100644 000000 aaa aaa gone.txt",
            "2 R. N... 100644 100644 100644 aaa aaa R100 new name.txt",
            "old name.txt",
            "u UU N... 100644 100644 100644 100644 a b c conflict.txt",
            "? untracked dir/with\nnewline ü.txt",
            "1 .M S.M. 160000 160000 160000 aaa aaa vendor/sub",
        ]);
        let report = parse(&input, 100).unwrap();
        assert_eq!(report.head, Head::Branch { name: "main".into(), oid: OID.into() });
        assert_eq!(report.upstream, Some(Upstream { name: "origin/main".into(), ahead: 2, behind: 1, gone: false }));
        let c = &report.changes;
        assert_eq!((c.total, c.staged, c.unstaged, c.untracked, c.conflicted), (6, 2, 2, 1, 1));
        assert_eq!(c.entries[0].path, "src/a file.rs");
        assert_eq!(c.entries[0].index, Some(ChangeKind::Modified));
        assert_eq!(c.entries[1].worktree, Some(ChangeKind::Deleted));
        assert_eq!(c.entries[2].path, "new name.txt");
        assert_eq!(c.entries[2].orig_path.as_deref(), Some("old name.txt"));
        assert_eq!(c.entries[3].conflict.as_deref(), Some("UU"));
        assert_eq!(c.entries[4].path, "untracked dir/with\nnewline ü.txt");
        assert!(c.entries[4].untracked);
        assert!(c.entries[5].submodule);
    }

    #[test]
    fn detects_unborn_detached_and_gone_upstream() {
        let unborn = parse(&record(&["# branch.oid (initial)", "# branch.head trunk"]), 10).unwrap();
        assert_eq!(unborn.head, Head::Unborn { name: "trunk".into() });
        assert_eq!(unborn.upstream, None);

        let detached = parse(&record(&[&format!("# branch.oid {OID}"), "# branch.head (detached)"]), 10).unwrap();
        assert_eq!(detached.head, Head::Detached { oid: OID.into() });

        let gone =
            parse(&record(&[&format!("# branch.oid {OID}"), "# branch.head f", "# branch.upstream origin/f"]), 10)
                .unwrap();
        assert!(gone.upstream.unwrap().gone);
    }

    #[test]
    fn truncates_entries_but_counts_everything() {
        let mut parts = vec![format!("# branch.oid {OID}"), "# branch.head main".to_owned()];
        parts.extend((0..5).map(|i| format!("? file{i}")));
        let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
        let report = parse(&record(&parts), 2).unwrap();
        assert_eq!(report.changes.entries.len(), 2);
        assert_eq!(report.changes.total, 5);
        assert_eq!(report.changes.untracked, 5);
    }

    #[test]
    fn rejects_malformed_output() {
        let head = format!("# branch.oid {OID}");
        for bad in [
            record(&[&head, "# branch.head m", "1 M. N..."]),
            record(&[&head, "# branch.head m", "2 R. N... 1 1 1 a a R100 only-new"]),
            record(&[&head, "# branch.head m", "1 Z. N... 1 1 1 a a p"]),
            record(&[&head, "# branch.head m", "x what"]),
            record(&["# branch.head m"]),
        ] {
            assert!(parse(&bad, 10).is_err());
        }
    }
}
