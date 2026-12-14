//! Resolving conflicted files (MERGE-4, CONF-1..8).
//!
//! The three versions come from the index stages (1 base, 2 ours, 3 theirs);
//! the working file holds Git's merge with conflict markers. A file is only
//! changed by an explicit action (CONF-7): taking one side, or saving the
//! text the user edited. Both stage the file, which marks it resolved.

use std::fs;
use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::staging::{stage, validate_path};
use super::{Git, GitError, RunOptions};

/// Conflicted files larger than this are not loaded into the editor.
pub const MAX_CONFLICT_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ConflictVersions {
    pub path: String,
    /// Common ancestor; `None` when both sides added the file.
    pub base: Option<String>,
    /// The current side (HEAD); `None` when it deleted the file.
    pub ours: Option<String>,
    /// The incoming side; `None` when it deleted the file.
    pub theirs: Option<String>,
    /// The working file with Git's conflict markers; `None` when it is missing.
    pub merged: Option<String>,
    /// Some version is not text, or too large: only taking a side is offered.
    pub binary: bool,
}

/// The index stages present for a path: 1 base, 2 ours, 3 theirs.
fn stages(git: &Git, root: &Path, path: &str) -> Result<Vec<u8>, GitError> {
    let output = git.run_with(root, ["ls-files", "--unmerged", "-z", "--", path], RunOptions::read())?;
    let mut found = Vec::new();
    for record in output.stdout.split(|b| *b == 0).filter(|r| !r.is_empty()) {
        // "<mode> <oid> <stage>\t<path>"
        let text = String::from_utf8_lossy(record);
        let Some((meta, name)) = text.split_once('\t') else { continue };
        if name != path {
            continue;
        }
        if let Some(stage) = meta.split(' ').nth(2).and_then(|s| s.parse().ok()) {
            found.push(stage);
        }
    }
    Ok(found)
}

/// Text of a stage, or `Err(())` when it is binary or too large.
fn read_stage(git: &Git, root: &Path, stage: u8, path: &str) -> Result<Result<String, ()>, GitError> {
    let spec = format!(":{stage}:{path}");
    let size = git.run(root, ["cat-file", "-s", &spec])?;
    let size: usize = size.stdout_str()?.trim().parse().map_err(|_| GitError::Unexpected("blob size"))?;
    if size > MAX_CONFLICT_BYTES {
        return Ok(Err(()));
    }
    let bytes = git.run(root, ["cat-file", "blob", &spec])?.stdout;
    Ok(text(bytes))
}

fn text(bytes: Vec<u8>) -> Result<String, ()> {
    if bytes.contains(&0) {
        return Err(());
    }
    String::from_utf8(bytes).map_err(|_| ())
}

/// Resolves the working file, refusing links that leave the working tree.
fn working_file(root: &Path, path: &str) -> Result<std::path::PathBuf, GitError> {
    validate_path(path)?;
    let file = root.join(path);
    let parent = file.parent().ok_or(GitError::InvalidInput("invalid file path"))?;
    if !parent.canonicalize()?.starts_with(root.canonicalize()?) {
        return Err(GitError::InvalidInput("the file is outside the repository"));
    }
    if file.symlink_metadata().is_ok_and(|m| m.file_type().is_symlink()) {
        return Err(GitError::InvalidInput("the file is a symbolic link"));
    }
    Ok(file)
}

pub fn versions(git: &Git, root: &Path, path: &str) -> Result<ConflictVersions, GitError> {
    validate_path(path)?;
    let present = stages(git, root, path)?;
    if present.is_empty() {
        return Err(GitError::InvalidInput("the file has no conflict"));
    }
    let mut binary = false;
    let mut load = |stage: u8| -> Result<Option<String>, GitError> {
        if !present.contains(&stage) {
            return Ok(None);
        }
        Ok(match read_stage(git, root, stage, path)? {
            Ok(text) => Some(text),
            Err(()) => {
                binary = true;
                None
            }
        })
    };
    let base = load(1)?;
    let ours = load(2)?;
    let theirs = load(3)?;
    let file = working_file(root, path)?;
    let merged = match fs::metadata(&file) {
        Ok(meta) if meta.len() as usize > MAX_CONFLICT_BYTES => {
            binary = true;
            None
        }
        Ok(_) => match text(fs::read(&file)?) {
            Ok(text) => Some(text),
            Err(()) => {
                binary = true;
                None
            }
        },
        Err(_) => None,
    };
    Ok(ConflictVersions { path: path.to_owned(), base, ours, theirs, merged, binary })
}

/// Which side to keep for a whole file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Side {
    Ours,
    Theirs,
}

/// Keeps one side's version of the whole file and marks it resolved. When
/// that side deleted the file, the file is removed.
pub fn take(git: &Git, root: &Path, path: &str, side: Side) -> Result<(), GitError> {
    validate_path(path)?;
    let present = stages(git, root, path)?;
    if present.is_empty() {
        return Err(GitError::InvalidInput("the file has no conflict"));
    }
    let (stage, flag) = match side {
        Side::Ours => (2, "--ours"),
        Side::Theirs => (3, "--theirs"),
    };
    if present.contains(&stage) {
        git.run_with(root, ["checkout", flag, "--", path], RunOptions::write())?;
        stage_paths(git, root, path)
    } else {
        git.run_with(root, ["rm", "--quiet", "--", path], RunOptions::write())?;
        Ok(())
    }
}

fn stage_paths(git: &Git, root: &Path, path: &str) -> Result<(), GitError> {
    stage(git, root, &[path.to_owned()])
}

/// Writes the text the user resolved and marks the file resolved (CONF-2, CONF-5).
pub fn save(git: &Git, root: &Path, path: &str, content: &str) -> Result<(), GitError> {
    let file = working_file(root, path)?;
    if stages(git, root, path)?.is_empty() {
        return Err(GitError::InvalidInput("the file has no conflict"));
    }
    fs::write(&file, content)?;
    stage_paths(git, root, path)
}

/// Whether the text still has conflict markers, so the UI can warn before
/// marking a file resolved.
pub fn has_markers(content: &str) -> bool {
    content.lines().any(|line| line.starts_with("<<<<<<< ") || line.starts_with(">>>>>>> ") || line == "=======")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_markers() {
        assert!(has_markers("a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> x\n"));
        assert!(!has_markers("a\n== not a marker\n"));
    }
}
