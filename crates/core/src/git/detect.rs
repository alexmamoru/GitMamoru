//! Finding the Git executable and checking its version.

use std::path::{Path, PathBuf};

use serde::Serialize;
use ts_rs::TS;

use super::runner::{find_in_path, is_executable};
use super::{Git, GitError, RunOptions};

/// Oldest supported Git: the version in Ubuntu 22.04 (REQUIREMENTS DEC-1).
pub const MIN_VERSION: (u32, u32, u32) = (2, 34, 0);

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GitInfo {
    pub executable: String,
    pub version: String,
    /// Git LFS version when the `git lfs` extension is installed.
    pub lfs_version: Option<String>,
}

/// Returns the executable to use: the configured one, or `git` from `PATH`.
pub fn locate(configured: Option<&Path>) -> Result<PathBuf, GitError> {
    match configured {
        Some(path) if is_executable(path) => Ok(path.to_path_buf()),
        Some(path) => Err(GitError::NotFound(path.to_path_buf())),
        None => find_in_path("git").ok_or_else(|| GitError::NotFound(PathBuf::from("git"))),
    }
}

/// Parses `git version 2.43.0` (and suffixed forms such as `2.39.2.rc1`).
pub fn parse_version(output: &str) -> Option<(u32, u32, u32)> {
    let version = output.trim().strip_prefix("git version ")?;
    let mut parts = version.split(['.', ' ', '-']).map(|part| {
        let digits: String = part.chars().take_while(char::is_ascii_digit).collect();
        digits.parse::<u32>().ok()
    });
    Some((parts.next()??, parts.next()??, parts.next().flatten().unwrap_or(0)))
}

/// Runs the executable to learn its version and refuses versions that are too old.
pub fn inspect(git: &Git) -> Result<GitInfo, GitError> {
    let root = Path::new("/");
    let output = git.run(root, ["--version"])?;
    let text = output.stdout_str()?.trim().to_owned();
    let version = parse_version(&text).ok_or(GitError::Unexpected("git --version"))?;
    let display = text.strip_prefix("git version ").unwrap_or(&text).to_owned();
    if version < MIN_VERSION {
        let (major, minor, patch) = MIN_VERSION;
        return Err(GitError::Unsupported { version: display, required: format!("{major}.{minor}.{patch}") });
    }
    // `git lfs` is optional; a failure only means it is not installed.
    let lfs_version = git
        .run_with(root, ["lfs", "version"], RunOptions::read().ok_codes(&[0, 1]))
        .ok()
        .filter(|out| out.code == 0)
        .and_then(|out| out.stdout_str().ok().and_then(|s| s.split_whitespace().next()).map(str::to_owned));
    Ok(GitInfo { executable: git.executable().to_string_lossy().into_owned(), version: display, lfs_version })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_versions() {
        assert_eq!(parse_version("git version 2.43.0\n"), Some((2, 43, 0)));
        assert_eq!(parse_version("git version 2.39.2.rc1"), Some((2, 39, 2)));
        assert_eq!(parse_version("git version 2.45"), Some((2, 45, 0)));
        assert_eq!(parse_version("git version 2.34.1 (Debian)"), Some((2, 34, 1)));
        assert_eq!(parse_version("hg version 6"), None);
        assert_eq!(parse_version("git version x.y"), None);
    }

    #[test]
    fn minimum_version_comparison() {
        assert!((2, 33, 9) < MIN_VERSION);
        assert!((2, 34, 0) >= MIN_VERSION);
        assert!((3, 0, 0) >= MIN_VERSION);
    }

    #[test]
    fn configured_path_must_be_an_executable_file() {
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(locate(Some(dir.path())), Err(GitError::NotFound(_))));
        assert!(matches!(locate(Some(&dir.path().join("nope"))), Err(GitError::NotFound(_))));
    }
}
