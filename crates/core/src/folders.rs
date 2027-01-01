//! Lists folders for the interface's own folder picker, used where there is no
//! window for a dialog of the system.

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

/// More entries than anyone scrolls through.
const MAX_ENTRIES: usize = 5000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FolderEntry {
    pub name: String,
    pub path: String,
    pub file: bool,
    /// Holds a Git repository.
    pub repository: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FolderList {
    pub path: String,
    /// `None` for the root folder.
    pub parent: Option<String>,
    /// Folders first, hidden ones after the others.
    pub entries: Vec<FolderEntry>,
}

/// The content of `path`, or of the closest folder above it that exists, so a
/// path can be typed. Files only with `files`; names that are not UTF-8 are
/// left out, as no command could be given them.
pub fn list(path: &Path, files: bool) -> std::io::Result<FolderList> {
    let folder = path.ancestors().find(|folder| folder.is_dir()).unwrap_or(Path::new("/"));
    let mut entries: Vec<FolderEntry> = std::fs::read_dir(folder)?
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let folder = path.is_dir();
            if !folder && !files {
                return None;
            }
            Some(FolderEntry {
                name: entry.file_name().into_string().ok()?,
                repository: folder && path.join(".git").exists(),
                path: path.to_str()?.to_owned(),
                file: !folder,
            })
        })
        .take(MAX_ENTRIES)
        .collect();
    entries.sort_by_cached_key(|entry| (entry.file, entry.name.starts_with('.'), entry.name.to_lowercase()));
    Ok(FolderList {
        path: folder.to_string_lossy().into_owned(),
        parent: folder.parent().map(|parent| parent.to_string_lossy().into_owned()),
        entries,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_folders_and_finds_the_closest_one() {
        let dir = tempfile::tempdir().unwrap();
        for folder in ["b/.git", "A", ".hidden"] {
            std::fs::create_dir_all(dir.path().join(folder)).unwrap();
        }
        std::fs::write(dir.path().join("key"), "").unwrap();
        let names = |list: &FolderList| list.entries.iter().map(|e| e.name.clone()).collect::<Vec<_>>();

        let found = list(dir.path(), false).unwrap();
        assert_eq!(names(&found), ["A", "b", ".hidden"]);
        assert_eq!(found.entries.iter().map(|e| e.repository).collect::<Vec<_>>(), [false, true, false]);
        assert_eq!(names(&list(dir.path(), true).unwrap()), ["A", "b", ".hidden", "key"]);
        assert_eq!(list(&dir.path().join("A/not/there"), false).unwrap().path, dir.path().join("A").to_str().unwrap());
        assert_eq!(list(Path::new("/"), false).unwrap().parent, None);
    }
}
