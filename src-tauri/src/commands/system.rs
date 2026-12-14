use gitmamoru_core::error::AppError;
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

use super::blocking;

/// Shows the native folder picker. Returns `None` when the user cancels.
/// The dialog runs in the backend so the webview needs no file-system permission.
#[tauri::command]
pub async fn pick_directory(
    window: WebviewWindow,
    title: String,
    directory: Option<String>,
) -> Result<Option<String>, AppError> {
    blocking(move || {
        let mut dialog = window.dialog().file().set_title(title).set_parent(&window);
        if let Some(directory) = directory.filter(|d| std::path::Path::new(d).is_dir()) {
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
