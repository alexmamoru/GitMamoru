use gitmamoru_core::app::{APP_NAME, AppInfo};
use gitmamoru_core::error::AppError;
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn app_info(state: State<'_, AppState>) -> Result<AppInfo, AppError> {
    let schema_version = state.store()?.schema_version()?;
    Ok(AppInfo {
        name: APP_NAME.to_owned(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        schema_version,
    })
}
