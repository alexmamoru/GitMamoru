use gitmamoru_core::browsers::{self, Browser, BrowserChoice};
use gitmamoru_core::error::AppError;
use gitmamoru_core::platform::OPEN;
use tauri::State;

use super::blocking;
use crate::state::AppState;

/// Opens a web page in the browser chosen in the settings, else the default
/// one (e.g. GitLab's token page). Only http and https addresses are accepted.
#[tauri::command]
pub async fn open_url(state: State<'_, AppState>, url: String) -> Result<(), AppError> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://"))
        || url.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(AppError::new(gitmamoru_core::error::ErrorCode::InvalidInput, "The address is not valid."));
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
        let mut child = std::process::Command::new(program)
            .args(args)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|err| AppError::internal(format!("Could not start {program}.")).with_detail(err.to_string()))?;
        std::thread::spawn(move || child.wait());
        Ok(())
    })
    .await
}

/// The installed browsers, for the setting.
#[tauri::command]
pub async fn browsers_list() -> Result<Vec<Browser>, AppError> {
    blocking(|| Ok(browsers::list())).await
}
