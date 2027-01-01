//! File actions of the changes panel that do not go through Git: adding
//! ignore rules, deleting a file and opening it with the desktop.
//!
//! Every path is relative to the working tree and checked to stay inside it,
//! also through symbolic links of its folders.

use std::fs::OpenOptions;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use serde::Deserialize;
use ts_rs::TS;

use super::GitError;
use super::staging::validate_path;

/// Replaces a file as a whole: with a full disk, or when the computer stops
/// half-way, it still has its old content. Permissions stay.
pub(crate) fn write_whole(file: &Path, content: &[u8]) -> std::io::Result<()> {
    use std::os::unix::fs::MetadataExt;
    // A link is followed, not replaced.
    let file = file.canonicalize().unwrap_or_else(|_| file.to_owned());
    let old = match file.metadata() {
        Ok(meta) => Some(meta),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => None,
        Err(err) => return Err(err),
    };
    let folder = file.parent().unwrap_or(Path::new("."));
    let mut builder = tempfile::Builder::new();
    builder.prefix(".gitmamoru-");
    let mut new = match builder.tempfile_in(folder) {
        Ok(new) => new,
        // The file can be written though its folder cannot.
        Err(err) if err.kind() == std::io::ErrorKind::PermissionDenied && old.is_some() => {
            return std::fs::write(&file, content);
        }
        Err(err) => return Err(err),
    };
    new.write_all(content)?;
    match &old {
        // Not ours, or with other names: a new file would not be the same one.
        Some(meta) if meta.nlink() > 1 || new.as_file().metadata()?.uid() != meta.uid() => {
            return std::fs::write(&file, content);
        }
        Some(meta) => {
            // A file without the right to write is refused, as when written directly.
            OpenOptions::new().write(true).open(&file)?;
            new.as_file().set_permissions(meta.permissions())?;
        }
        // Permissions of a new file are the system's default ones.
        None => {
            drop(new);
            return std::fs::write(&file, content);
        }
    }
    new.as_file().sync_all()?;
    new.persist(&file).map_err(|err| err.error)?;
    Ok(())
}

/// A rule added to the repository's `.gitignore`.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum IgnoreRule {
    /// This file only: `/dir/name`.
    File { path: String },
    /// Every file with this extension anywhere: `*.ext`.
    Extension { extension: String },
    /// This folder: `/dir/`.
    Folder { path: String },
}

/// Escapes characters that have a meaning in gitignore patterns.
fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for (i, c) in text.chars().enumerate() {
        let leading = i == 0 && (c == '#' || c == '!');
        if leading || matches!(c, '*' | '?' | '[' | ']' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    // Trailing spaces are dropped by Git unless escaped.
    if out.ends_with(' ') {
        let trimmed = out.trim_end_matches(' ').len();
        let spaces = out.len() - trimmed;
        out.truncate(trimmed);
        out.push_str(&"\\ ".repeat(spaces));
    }
    out
}

/// The `.gitignore` line for a rule.
pub fn ignore_pattern(rule: &IgnoreRule) -> Result<String, GitError> {
    let pattern = match rule {
        IgnoreRule::File { path } => {
            validate_path(path)?;
            format!("/{}", escape(path))
        }
        IgnoreRule::Folder { path } => {
            validate_path(path)?;
            format!("/{}/", escape(path.trim_end_matches('/')))
        }
        IgnoreRule::Extension { extension } => {
            let ok = !extension.is_empty() && !extension.contains(['/', '\0']) && !extension.starts_with('.');
            if !ok {
                return Err(GitError::InvalidInput("invalid file extension"));
            }
            format!("*.{}", escape(extension))
        }
    };
    if pattern.contains(['\n', '\r']) {
        return Err(GitError::InvalidInput("invalid file path"));
    }
    Ok(pattern)
}

/// Appends the rule to `.gitignore` at the root of the working tree, creating
/// the file if needed. A rule already present is not added twice.
pub fn add_ignore(root: &Path, rule: &IgnoreRule) -> Result<String, GitError> {
    let pattern = ignore_pattern(rule)?;
    let path = root.join(".gitignore");
    if path.symlink_metadata().is_ok_and(|m| m.file_type().is_symlink()) {
        return Err(GitError::InvalidInput(".gitignore is a symbolic link"));
    }
    let mut file = OpenOptions::new().read(true).append(true).create(true).open(&path)?;
    let mut existing = String::new();
    file.read_to_string(&mut existing)?;
    if existing.lines().any(|line| line == pattern) {
        return Ok(pattern);
    }
    file.seek(SeekFrom::End(0))?;
    let separator = if existing.is_empty() || existing.ends_with('\n') { "" } else { "\n" };
    file.write_all(format!("{separator}{pattern}\n").as_bytes())?;
    Ok(pattern)
}

/// Resolves `relative` inside `root`, refusing paths whose folders lead
/// outside the working tree through symbolic links.
pub(super) fn inside(root: &Path, relative: &str) -> Result<PathBuf, GitError> {
    validate_path(relative)?;
    let root = root.canonicalize()?;
    let full = root.join(relative);
    let name = full.file_name().ok_or(GitError::InvalidInput("invalid file path"))?;
    let parent = full.parent().ok_or(GitError::InvalidInput("invalid file path"))?.canonicalize()?;
    let Ok(folder) = parent.strip_prefix(&root) else {
        return Err(GitError::InvalidInput("the file is outside the repository"));
    };
    // Also through a link, and in a repository inside this one.
    if folder.iter().chain([name]).any(|part| part == ".git") {
        return Err(GitError::InvalidInput("files inside .git are Git's own"));
    }
    Ok(full)
}

/// Deletes a file of the working tree. Folders are refused; a symbolic link
/// is removed itself, not its target.
pub fn delete_file(root: &Path, relative: &str) -> Result<(), GitError> {
    let full = inside(root, relative)?;
    let meta = full.symlink_metadata()?;
    if meta.is_dir() {
        return Err(GitError::InvalidInput("folders cannot be deleted here"));
    }
    std::fs::remove_file(full)?;
    Ok(())
}

/// The path to hand to the desktop: the file, or its folder to show it.
pub fn open_target(root: &Path, relative: &str, folder: bool) -> Result<PathBuf, GitError> {
    let full = inside(root, relative)?;
    if folder {
        return Ok(full.parent().map(Path::to_path_buf).unwrap_or_else(|| root.to_path_buf()));
    }
    if !full.exists() {
        return Err(GitError::InvalidInput("the file does not exist"));
    }
    Ok(full)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str) -> IgnoreRule {
        IgnoreRule::File { path: path.into() }
    }

    #[test]
    fn patterns_are_anchored_and_escaped() {
        assert_eq!(ignore_pattern(&file("a/b.deb")).unwrap(), "/a/b.deb");
        assert_eq!(ignore_pattern(&file("x[1]*.txt")).unwrap(), "/x\\[1\\]\\*.txt");
        assert_eq!(ignore_pattern(&file("#notes")).unwrap(), "/\\#notes");
        assert_eq!(ignore_pattern(&file("end ")).unwrap(), "/end\\ ");
        assert_eq!(ignore_pattern(&IgnoreRule::Folder { path: ".ddev".into() }).unwrap(), "/.ddev/");
        assert_eq!(ignore_pattern(&IgnoreRule::Extension { extension: "deb".into() }).unwrap(), "*.deb");
        assert!(ignore_pattern(&file("../x")).is_err());
        assert!(ignore_pattern(&file("a\nb")).is_err());
        assert!(ignore_pattern(&IgnoreRule::Extension { extension: "a/b".into() }).is_err());
    }

    #[test]
    fn adds_a_rule_once_on_its_own_line() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(".gitignore"), "target").unwrap();
        add_ignore(dir.path(), &file("x.deb")).unwrap();
        add_ignore(dir.path(), &file("x.deb")).unwrap();
        assert_eq!(std::fs::read_to_string(dir.path().join(".gitignore")).unwrap(), "target\n/x.deb\n");
    }

    #[test]
    fn deletes_files_inside_only() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.txt"), "x").unwrap();
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        delete_file(dir.path(), "a.txt").unwrap();
        assert!(!dir.path().join("a.txt").exists());
        assert!(delete_file(dir.path(), "sub").is_err());
        // A folder itself can be opened, one that is gone cannot.
        let sub = dir.path().join("sub").canonicalize().unwrap();
        assert_eq!(open_target(dir.path(), "sub", false).unwrap(), sub);
        assert!(open_target(dir.path(), "gone", false).is_err());
        assert!(delete_file(dir.path(), "../a.txt").is_err());

        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("keep.txt"), "x").unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("link")).unwrap();
        assert!(delete_file(dir.path(), "link/keep.txt").is_err());

        // Git's own files stay, also through a link and in a repository inside.
        std::fs::create_dir_all(dir.path().join("lib/.git")).unwrap();
        std::fs::create_dir(dir.path().join(".git")).unwrap();
        std::os::unix::fs::symlink(".git", dir.path().join("own")).unwrap();
        for path in [".git/config", "own/config", "lib/.git/config"] {
            std::fs::write(dir.path().join(path), "x").unwrap();
            assert!(delete_file(dir.path(), path).is_err(), "{path}");
        }
        assert!(outside.path().join("keep.txt").exists());
    }

    #[test]
    fn a_file_is_written_as_a_whole() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.sh");
        write_whole(&file, b"one").unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o750)).unwrap();
        write_whole(&file, b"two").unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"two");
        assert_eq!(file.metadata().unwrap().mode() & 0o777, 0o750);

        // Another name and a link of the file show the new content too.
        std::fs::hard_link(&file, dir.path().join("b")).unwrap();
        symlink("a.sh", dir.path().join("c")).unwrap();
        write_whole(&dir.path().join("c"), b"three").unwrap();
        for name in ["a.sh", "b", "c"] {
            assert_eq!(std::fs::read(dir.path().join(name)).unwrap(), b"three");
        }
        assert!(dir.path().join("c").symlink_metadata().unwrap().is_symlink());

        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o400)).unwrap();
        assert!(write_whole(&file, b"four").is_err(), "read-only");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 3, "no temporary file stays");
    }
}
