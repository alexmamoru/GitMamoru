//! Commands that show a file dialog of the system. Only the window has them.
//!
//! The dialogs run in the backend so the webview needs no file-system permission.

use std::path::Path;

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::{operations, profile};
use tauri::{Runtime, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::{absolute_path, blocking};
use crate::state::AppState;

/// Shows the native folder picker. Returns `None` when the user cancels.
#[tauri::command]
pub async fn pick_directory<R: Runtime>(
    window: WebviewWindow<R>,
    title: String,
    directory: Option<String>,
) -> Result<Option<String>, AppError> {
    blocking(move || {
        let mut dialog = window.dialog().file().set_title(title).set_parent(&window);
        if let Some(directory) = directory.filter(|d| Path::new(d).is_dir()) {
            dialog = dialog.set_directory(directory);
        }
        let Some(picked) = dialog.blocking_pick_folder() else { return Ok(None) };
        let path = picked
            .into_path()
            .map_err(|e| AppError::internal("The selected folder is not usable.").with_detail(e.to_string()))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
}

/// Lets the user choose an SSH key, starting in `~/.ssh`. `None` when cancelled.
#[tauri::command]
pub async fn pick_ssh_key<R: Runtime>(window: WebviewWindow<R>, title: String) -> Result<Option<String>, AppError> {
    blocking(move || {
        let mut dialog = window.dialog().file().set_title(title).set_parent(&window);
        let directory = std::env::var_os("HOME").map(|home| Path::new(&home).join(".ssh"));
        if let Some(directory) = directory.filter(|d| d.is_dir()) {
            dialog = dialog.set_directory(directory);
        }
        let Some(picked) = dialog.blocking_pick_file() else { return Ok(None) };
        let path = picked
            .into_path()
            .map_err(|e| AppError::internal("The selected file is not usable.").with_detail(e.to_string()))?;
        Ok(Some(profile::check_ssh_key(&path.to_string_lossy())?))
    })
    .await
}

/// Asks where to save `patch` (named `file_name`) and writes it. Returns the
/// file written, or `None` when the user cancels.
fn save_patch<R: Runtime>(
    window: &WebviewWindow<R>,
    root: &Path,
    patch: &[u8],
    file_name: &str,
    title: String,
) -> Result<Option<String>, AppError> {
    let name = Path::new(file_name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "changes.patch".into());
    let Some(target) = window
        .dialog()
        .file()
        .set_title(title)
        .set_parent(window)
        .set_directory(root)
        .set_file_name(name)
        .add_filter("Patch", &["patch", "diff"])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let target = target
        .into_path()
        .map_err(|e| AppError::internal("The chosen file is not usable.").with_detail(e.to_string()))?;
    std::fs::write(&target, patch)
        .map_err(|e| AppError::internal("Could not write the patch.").with_detail(e.to_string()))?;
    Ok(Some(target.to_string_lossy().into_owned()))
}

/// Saves the patch of a commit where the user chooses.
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
        save_patch(&window, &root, &patch, &file_name, title)
    })
    .await
}

/// Saves a patch of uncommitted changes in some files where the user chooses.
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
        save_patch(&window, &root, &patch, &file_name, title)
    })
    .await
}
