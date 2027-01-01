use std::path::PathBuf;

use gitmamoru_core::browsers::{self, Browser, BrowserChoice};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::folders::{self, FolderList};
use gitmamoru_core::platform::OPEN;
use tauri::State;

use super::{absolute_path, blocking, launch};
use crate::state::AppState;

/// Opens a web page in the browser chosen in the settings, else the default
/// one (e.g. GitLab's token page). Only http and https addresses are accepted.
#[tauri::command]
pub async fn open_url(state: State<'_, AppState>, url: String) -> Result<(), AppError> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://"))
        || url.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(AppError::new(ErrorCode::InvalidInput, "The address is not valid."));
    }
    let choice = state
        .store()
        .ok()
        .and_then(|store| store.load_settings().ok())
        .and_then(|settings| settings.get(browsers::SETTING_KEY).cloned())
        .and_then(|raw| serde_json::from_str::<BrowserChoice>(&raw).ok())
        .unwrap_or(BrowserChoice::Default);
    blocking(move || {
        let command = browsers::command_for(&choice, &url).unwrap_or_else(|| vec![OPEN.to_owned(), url.clone()]);
        let (program, args) = command.split_first().expect("a command is never empty");
        launch(program, args)
    })
    .await
}

/// The installed browsers, for the setting.
#[tauri::command]
pub async fn browsers_list() -> Result<Vec<Browser>, AppError> {
    blocking(|| Ok(browsers::list())).await
}

/// Folders (and files) for the interface's own folder picker: what is in
/// `path`, or in the home folder when it is empty.
#[tauri::command]
pub async fn folder_list(path: String, files: bool) -> Result<FolderList, AppError> {
    blocking(move || {
        let home = || std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/"));
        let folder = match path.strip_prefix('~') {
            Some(rest) => home().join(rest.trim_start_matches('/')),
            None if path.is_empty() => home(),
            None => absolute_path(&path)?,
        };
        folders::list(&folder, files)
            .map_err(|err| AppError::new(ErrorCode::Io, "The folder could not be read.").with_detail(err.to_string()))
    })
    .await
}
