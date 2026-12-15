//! Editing a working tree file inside the application (EDIT-1..3). Only
//! UTF-8 text files of the working tree are offered; line endings and a byte
//! order mark are kept as they were; a file changed on disk since it was read
//! is not overwritten unless the caller says so.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::GitError;
use super::staging::validate_path;

/// Files larger than this are not edited (EDIT-3).
pub const MAX_EDIT_BYTES: u64 = 2 * 1024 * 1024;
const BOM: &[u8] = b"\xEF\xBB\xBF";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum LineEnding {
    Lf,
    Crlf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TextFile {
    /// The text with `\n` line endings.
    pub content: String,
    pub line_ending: LineEnding,
    pub bom: bool,
    /// Identifies the bytes on disk; sent back when saving.
    pub version: String,
}

/// Why a file cannot be edited.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum NotEditable {
    Missing,
    TooLarge,
    Binary,
    NotUtf8,
    NotAFile,
}

fn version(bytes: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    format!("{:x}-{:016x}", bytes.len(), hasher.finish())
}

/// The file inside the working tree, with no symbolic link on the way, so a
/// write never leaves the repository (EDIT-3).
fn target(root: &Path, path: &str) -> Result<PathBuf, GitError> {
    validate_path(path)?;
    let root = root.canonicalize()?;
    let full = root.join(path);
    let mut current = root.clone();
    for component in Path::new(path).components() {
        current.push(component);
        if current.symlink_metadata().is_ok_and(|m| m.file_type().is_symlink()) {
            return Err(GitError::InvalidInput("the file is reached through a symbolic link"));
        }
    }
    if full.starts_with(root.join(".git")) {
        return Err(GitError::InvalidInput("files inside .git are not edited"));
    }
    Ok(full)
}

/// Reads a file for editing, or says why it cannot be edited.
pub fn read(root: &Path, path: &str) -> Result<Result<TextFile, NotEditable>, GitError> {
    let full = target(root, path)?;
    let meta = match full.symlink_metadata() {
        Ok(meta) => meta,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Err(NotEditable::Missing)),
        Err(err) => return Err(err.into()),
    };
    if !meta.is_file() {
        return Ok(Err(NotEditable::NotAFile));
    }
    if meta.len() > MAX_EDIT_BYTES {
        return Ok(Err(NotEditable::TooLarge));
    }
    let bytes = std::fs::read(&full)?;
    if bytes.iter().take(8000).any(|b| *b == 0) {
        return Ok(Err(NotEditable::Binary));
    }
    let bom = bytes.starts_with(BOM);
    let body = if bom { &bytes[BOM.len()..] } else { &bytes[..] };
    let Ok(text) = std::str::from_utf8(body) else { return Ok(Err(NotEditable::NotUtf8)) };
    let crlf = text.matches("\r\n").count();
    let lf = text.matches('\n').count() - crlf;
    let line_ending = if crlf > lf { LineEnding::Crlf } else { LineEnding::Lf };
    Ok(Ok(TextFile { content: text.replace("\r\n", "\n"), line_ending, bom, version: version(&bytes) }))
}

/// Writes the edited text in place with the file's line endings and byte
/// order mark (EDIT-2). Refused with `GitError::Stale` when the file on disk
/// is no longer `expected` (changed since it was read), unless `expected` is
/// `None`. Returns the new version.
pub fn write(
    root: &Path,
    path: &str,
    content: &str,
    line_ending: LineEnding,
    bom: bool,
    expected: Option<&str>,
) -> Result<String, GitError> {
    let full = target(root, path)?;
    if let Some(expected) = expected {
        let current = std::fs::read(&full)?;
        if version(&current) != expected {
            return Err(GitError::Stale("the file changed on disk"));
        }
    }
    let text = match line_ending {
        LineEnding::Lf => content.replace("\r\n", "\n"),
        LineEnding::Crlf => content.replace("\r\n", "\n").replace('\n', "\r\n"),
    };
    let mut bytes = Vec::with_capacity(text.len() + 3);
    if bom {
        bytes.extend_from_slice(BOM);
    }
    bytes.extend_from_slice(text.as_bytes());
    if bytes.len() as u64 > MAX_EDIT_BYTES {
        return Err(GitError::InvalidInput("the text is too large"));
    }
    // Keep the file's permissions: write in place rather than replacing it.
    std::fs::write(&full, &bytes)?;
    Ok(version(&bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_line_endings_and_bom_and_refuses_stale_writes() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("w.txt"), b"\xEF\xBB\xBFone\r\ntwo\r\n").unwrap();
        let file = read(root, "w.txt").unwrap().unwrap();
        assert_eq!(file.content, "one\ntwo\n");
        assert_eq!(file.line_ending, LineEnding::Crlf);
        assert!(file.bom);
        let v2 = write(root, "w.txt", "one\nTWO\n", file.line_ending, file.bom, Some(&file.version)).unwrap();
        assert_eq!(std::fs::read(root.join("w.txt")).unwrap(), b"\xEF\xBB\xBFone\r\nTWO\r\n");
        // The old version no longer matches.
        assert!(matches!(
            write(root, "w.txt", "x\n", LineEnding::Lf, false, Some(&file.version)),
            Err(GitError::Stale(_))
        ));
        write(root, "w.txt", "x\n", LineEnding::Lf, false, Some(&v2)).unwrap();
        assert_eq!(std::fs::read(root.join("w.txt")).unwrap(), b"x\n");
    }

    #[test]
    fn refuses_what_cannot_be_edited() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("bin"), [1u8, 0, 2]).unwrap();
        std::fs::write(root.join("latin1"), [b'a', 0xE9, b'\n']).unwrap();
        std::fs::create_dir(root.join("dir")).unwrap();
        assert_eq!(read(root, "bin").unwrap(), Err(NotEditable::Binary));
        assert_eq!(read(root, "latin1").unwrap(), Err(NotEditable::NotUtf8));
        assert_eq!(read(root, "dir").unwrap(), Err(NotEditable::NotAFile));
        assert_eq!(read(root, "gone").unwrap(), Err(NotEditable::Missing));
        assert!(read(root, "../x").is_err());
        std::fs::create_dir(root.join(".git")).unwrap();
        std::fs::write(root.join(".git/config"), "x").unwrap();
        assert!(read(root, ".git/config").is_err());
        std::os::unix::fs::symlink("/etc", root.join("link")).unwrap();
        assert!(read(root, "link/hostname").is_err());
    }
}
