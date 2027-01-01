//! Saving patches: where the user chooses, or, without a window to ask in
//! (the bridge), in the downloads folder.

use std::fs::File;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
#[cfg(feature = "window")]
use std::sync::atomic::{AtomicBool, Ordering};

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::operations;
use tauri::{Manager, Runtime, State, WebviewWindow};

use super::{absolute_path, blocking};
use crate::state::AppState;

/// Set by the bridge: also the application with a window can run as one.
#[cfg(feature = "window")]
static NO_DIALOGS: AtomicBool = AtomicBool::new(false);

/// Patches are saved without asking from now on.
pub fn without_dialogs() {
    #[cfg(feature = "window")]
    NO_DIALOGS.store(true, Ordering::Relaxed);
}

/// Writes `patch` into `folder` under `name`, or with a number when there is
/// such a file already.
fn write_new(folder: &Path, name: &str, patch: &[u8]) -> std::io::Result<PathBuf> {
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name, "patch"));
    std::fs::create_dir_all(folder)?;
    let mut number = 0;
    loop {
        let suffix = if number == 0 { String::new() } else { format!("-{number}") };
        let target = folder.join(format!("{stem}{suffix}.{extension}"));
        match File::options().write(true).create_new(true).open(&target) {
            Ok(mut file) => return file.write_all(patch).map(|()| target),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => number += 1,
            Err(e) => return Err(e),
        }
    }
}

/// Saves `patch` (named `file_name`). Returns the file written, or `None`
/// when the user cancels.
#[cfg_attr(not(feature = "window"), allow(unused_variables))]
fn save<R: Runtime>(
    window: &WebviewWindow<R>,
    root: &Path,
    patch: &[u8],
    file_name: &str,
    title: String,
) -> Result<Option<String>, AppError> {
    let failed = |e: std::io::Error| AppError::internal("Could not write the patch.").with_detail(e.to_string());
    let name = Path::new(file_name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "changes.patch".into());
    #[cfg(feature = "window")]
    if !NO_DIALOGS.load(Ordering::Relaxed) {
        let Some(target) = super::dialogs::patch_target(window, root, &name, title)? else { return Ok(None) };
        std::fs::write(&target, patch).map_err(failed)?;
        return Ok(Some(target.to_string_lossy().into_owned()));
    }
    let folder = window
        .path()
        .download_dir()
        .or_else(|_| window.path().home_dir())
        .map_err(|e| AppError::internal("The downloads folder is not known.").with_detail(e.to_string()))?;
    let target = write_new(&folder, &name, patch).map_err(failed)?;
    Ok(Some(target.to_string_lossy().into_owned()))
}

/// Saves the patch of a commit where the user
/// chooses, or in the downloads folder.
#[tauri::command]
pub async fn patch_save<R: Runtime>(
    window: WebviewWindow<R>,
    state: State<'_, AppState>,
    path: String,
    oid: String,
    file_name: String,
    title: String,
) -> Result<Option<String>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let patch = {
            let _guard = state.locks.read(&root);
            operations::format_patch(&git, &root, &oid)?
        };
        save(&window, &root, &patch, &file_name, title)
    })
    .await
}

/// Saves a patch of uncommitted changes in some files where the user
/// chooses, or in the downloads folder.
#[tauri::command]
pub async fn patch_files_save<R: Runtime>(
    window: WebviewWindow<R>,
    state: State<'_, AppState>,
    path: String,
    files: Vec<String>,
    staged: bool,
    file_name: String,
    title: String,
) -> Result<Option<String>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let patch = {
            let _guard = state.locks.read(&root);
            operations::files_patch(&git, &root, &files, staged)?
        };
        save(&window, &root, &patch, &file_name, title)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_patch_replaces_no_other_file() {
        let dir = tempfile::tempdir().unwrap();
        let first = write_new(dir.path(), "a.patch", b"1").unwrap();
        let second = write_new(dir.path(), "a.patch", b"2").unwrap();
        assert!(first.ends_with("a.patch") && second.ends_with("a-1.patch"));
        assert_eq!(std::fs::read(first).unwrap(), b"1");
        assert_eq!(std::fs::read(second).unwrap(), b"2");
    }
}
