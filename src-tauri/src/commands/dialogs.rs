//! Commands that show a file dialog of the system. Only the window has them.
//!
//! The dialogs run in the backend so the webview needs no file-system permission.

use std::path::{Path, PathBuf};

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::profile;
use tauri::{Runtime, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::blocking;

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

/// Asks where to save a patch; `None` when the user cancels.
pub fn patch_target<R: Runtime>(
    window: &WebviewWindow<R>,
    root: &Path,
    name: &str,
    title: String,
) -> Result<Option<PathBuf>, AppError> {
    window
        .dialog()
        .file()
        .set_title(title)
        .set_parent(window)
        .set_directory(root)
        .set_file_name(name)
        .add_filter("Patch", &["patch", "diff"])
        .blocking_save_file()
        .map(|file| {
            file.into_path()
                .map_err(|e| AppError::internal("The chosen file is not usable.").with_detail(e.to_string()))
        })
        .transpose()
}
