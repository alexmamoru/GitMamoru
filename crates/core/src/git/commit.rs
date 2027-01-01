//! Details of one commit: full message, people, parents, changed files.

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::status::ChangeKind;
use super::{Git, GitError, is_object_id};

/// Changed files listed for one commit; the rest are only counted.
pub const FILE_LIMIT: usize = 5000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Signature {
    pub name: String,
    pub email: String,
    /// Unix seconds.
    #[ts(type = "number")]
    pub time: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ChangedFile {
    pub path: String,
    /// Source of a rename or copy.
    pub orig_path: Option<String>,
    pub kind: ChangeKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CommitDetails {
    pub oid: String,
    pub parents: Vec<String>,
    pub author: Signature,
    pub committer: Signature,
    /// Full message: subject, blank line, body.
    pub message: String,
    /// Changes against the first parent (all files for a root commit).
    pub files: Vec<ChangedFile>,
    pub files_total: u32,
}

fn kind(status: &str) -> Result<ChangeKind, GitError> {
    Ok(match status.as_bytes().first() {
        Some(b'A') => ChangeKind::Added,
        Some(b'M') => ChangeKind::Modified,
        Some(b'D') => ChangeKind::Deleted,
        Some(b'R') => ChangeKind::Renamed,
        Some(b'C') => ChangeKind::Copied,
        Some(b'T') => ChangeKind::TypeChanged,
        _ => return Err(GitError::Unexpected("diff-tree status")),
    })
}

/// Parses `diff-tree -z --name-status` output.
pub fn parse_files(output: &[u8], limit: usize) -> Result<(Vec<ChangedFile>, u32), GitError> {
    let text = |b: &[u8]| String::from_utf8_lossy(b).into_owned();
    let mut fields = output.split(|b| *b == 0).filter(|f| !f.is_empty());
    let mut files = Vec::new();
    let mut total = 0_u32;
    while let Some(status) = fields.next() {
        let status = text(status);
        let kind = kind(&status)?;
        let first = fields.next().ok_or(GitError::Unexpected("diff-tree path"))?;
        let (path, orig_path) = if matches!(kind, ChangeKind::Renamed | ChangeKind::Copied) {
            let second = fields.next().ok_or(GitError::Unexpected("diff-tree rename"))?;
            (text(second), Some(text(first)))
        } else {
            (text(first), None)
        };
        total += 1;
        if files.len() < limit {
            files.push(ChangedFile { path, orig_path, kind });
        }
    }
    Ok((files, total))
}

pub fn details(git: &Git, root: &Path, oid: &str) -> Result<CommitDetails, GitError> {
    if !is_object_id(oid) {
        return Err(GitError::InvalidInput("invalid commit id"));
    }
    let output = git.run(
        root,
        [
            "show",
            "-s",
            "--no-show-signature",
            "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%cn%x00%ce%x00%ct%x00%B",
            "--end-of-options",
            oid,
        ],
    )?;
    let text = output.stdout_lossy();
    let mut fields = text.splitn(9, '\0');
    let mut next = || fields.next().ok_or(GitError::Unexpected("show format"));
    let time = |s: &str| s.parse::<i64>().map_err(|_| GitError::Unexpected("commit time"));
    let full_oid = next()?.to_owned();
    let parents = next()?.split_whitespace().map(str::to_owned).collect();
    let author = Signature { name: next()?.to_owned(), email: next()?.to_owned(), time: time(next()?)? };
    let committer = Signature { name: next()?.to_owned(), email: next()?.to_owned(), time: time(next()?)? };
    let message = next()?.trim_end().to_owned();

    let diff = git.run(
        root,
        [
            "diff-tree",
            "-r",
            "-z",
            "--no-commit-id",
            "--name-status",
            "-M",
            "--root",
            "--diff-merges=first-parent",
            "--end-of-options",
            &full_oid,
        ],
    )?;
    let (files, files_total) = parse_files(&diff.stdout, FILE_LIMIT)?;
    Ok(CommitDetails { oid: full_oid, parents, author, committer, message, files, files_total })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_name_status_with_renames() {
        let output = b"M\0src/a b.rs\0R087\0old.txt\0new.txt\0A\0\xc3\xbc.md\0D\0gone\0";
        let (files, total) = parse_files(output, 10).unwrap();
        assert_eq!(total, 4);
        assert_eq!(files[0], ChangedFile { path: "src/a b.rs".into(), orig_path: None, kind: ChangeKind::Modified });
        assert_eq!(files[1].orig_path.as_deref(), Some("old.txt"));
        assert_eq!(files[1].path, "new.txt");
        assert_eq!(files[2].path, "ü.md");
        let (limited, total) = parse_files(output, 1).unwrap();
        assert_eq!((limited.len(), total), (1, 4));
    }

    #[test]
    fn rejects_malformed_output() {
        assert!(parse_files(b"M\0", 10).is_err());
        assert!(parse_files(b"R100\0only-old\0", 10).is_err());
        assert!(parse_files(b"X\0p\0", 10).is_err());
    }
}
