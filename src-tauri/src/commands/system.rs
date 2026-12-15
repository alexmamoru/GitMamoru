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

/// Opens a web page in the default browser (e.g. GitLab's token page). Only
/// http and https addresses are accepted.
#[tauri::command]
pub async fn open_url(url: String) -> Result<(), AppError> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://"))
        || url.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(AppError::new(gitmamoru_core::error::ErrorCode::InvalidInput, "The address is not valid."));
    }
    blocking(move || {
        let mut child = std::process::Command::new("xdg-open")
            .arg(&url)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|err| AppError::internal("Could not start xdg-open.").with_detail(err.to_string()))?;
        std::thread::spawn(move || child.wait());
        Ok(())
    })
    .await
}
