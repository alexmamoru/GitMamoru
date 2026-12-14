//! The application identifier and the move of user data from an earlier one.
//!
//! Tauri derives the data, configuration and cache directories from the
//! identifier (`~/.local/share/<identifier>` and so on). When the identifier
//! changes, the directories of the old one are renamed once, so settings, the
//! repository list and user translations are kept.

use std::io;
use std::path::{Path, PathBuf};

/// The current application identifier; must match `src-tauri/tauri.conf.json`.
pub const IDENTIFIER: &str = "io.github.alexmamoru.GitMamoru";

/// Identifiers used by earlier builds, newest first.
pub const PREVIOUS_IDENTIFIERS: &[&str] = &["org.gitmamoru.GitMamoru"];

/// What happened to one base directory.
#[derive(Debug, PartialEq, Eq)]
pub enum Migration {
    /// Nothing to move: no old directory, or the new one already exists.
    None,
    /// The old directory was renamed to the new one.
    Moved { from: PathBuf, to: PathBuf },
}

/// Renames `<base>/<old>` to `<base>/<IDENTIFIER>` for the first old
/// identifier found, unless the new directory already exists. Never merges or
/// deletes anything.
pub fn migrate_dir(base: &Path) -> io::Result<Migration> {
    let target = base.join(IDENTIFIER);
    if target.exists() {
        return Ok(Migration::None);
    }
    for old in PREVIOUS_IDENTIFIERS {
        let source = base.join(old);
        // A symlink is left alone: renaming it would not move the data.
        if source.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            std::fs::rename(&source, &target)?;
            return Ok(Migration::Moved { from: source, to: target });
        }
    }
    Ok(Migration::None)
}

/// The XDG base directories Tauri uses on Linux: data, configuration, cache.
pub fn xdg_base_dirs() -> Vec<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let xdg = |var: &str, fallback: &str| {
        std::env::var_os(var)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .or_else(|| home.as_ref().map(|h| h.join(fallback)))
    };
    [xdg("XDG_DATA_HOME", ".local/share"), xdg("XDG_CONFIG_HOME", ".config"), xdg("XDG_CACHE_HOME", ".cache")]
        .into_iter()
        .flatten()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_the_old_directory_once() {
        let base = tempfile::tempdir().unwrap();
        let old = base.path().join(PREVIOUS_IDENTIFIERS[0]);
        std::fs::create_dir(&old).unwrap();
        std::fs::write(old.join("gitmamoru.db"), b"data").unwrap();

        let moved = migrate_dir(base.path()).unwrap();
        assert!(matches!(moved, Migration::Moved { .. }));
        assert!(!old.exists());
        assert_eq!(std::fs::read(base.path().join(IDENTIFIER).join("gitmamoru.db")).unwrap(), b"data");

        assert_eq!(migrate_dir(base.path()).unwrap(), Migration::None);
    }

    #[test]
    fn keeps_an_existing_new_directory() {
        let base = tempfile::tempdir().unwrap();
        std::fs::create_dir(base.path().join(PREVIOUS_IDENTIFIERS[0])).unwrap();
        std::fs::create_dir(base.path().join(IDENTIFIER)).unwrap();
        assert_eq!(migrate_dir(base.path()).unwrap(), Migration::None);
        assert!(base.path().join(PREVIOUS_IDENTIFIERS[0]).exists());
    }

    #[test]
    fn nothing_to_move() {
        let base = tempfile::tempdir().unwrap();
        assert_eq!(migrate_dir(base.path()).unwrap(), Migration::None);
        assert!(!base.path().join(IDENTIFIER).exists());
    }

    #[test]
    fn identifier_matches_the_tauri_configuration() {
        let config = include_str!("../../../src-tauri/tauri.conf.json");
        let value: serde_json::Value = serde_json::from_str(config).unwrap();
        assert_eq!(value["identifier"], IDENTIFIER);
    }
}
