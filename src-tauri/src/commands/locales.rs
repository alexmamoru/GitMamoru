use gitmamoru_core::error::AppError;
use gitmamoru_core::locales::{UserLocales, load_user_locales};
use tauri::{AppHandle, Manager, Runtime};

/// Directory, inside the application configuration directory, where users put
/// translation files.
const LOCALES_DIR: &str = "locales";

#[tauri::command]
pub async fn locales_load_user<R: Runtime>(app: AppHandle<R>) -> Result<UserLocales, AppError> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|err| AppError::internal("The configuration directory is unknown.").with_detail(err.to_string()))?;
    Ok(load_user_locales(&config_dir.join(LOCALES_DIR))?)
}

/// The system's locale for dates and times ("ru-UA"), or `None`.
#[tauri::command]
pub fn system_date_locale() -> Option<String> {
    gitmamoru_core::locales::system_date_locale()
}
