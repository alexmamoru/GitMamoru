use gitmamoru_core::app::{APP_NAME, AppInfo};
use gitmamoru_core::error::AppError;
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn app_info(state: State<'_, AppState>) -> Result<AppInfo, AppError> {
    let store = state.store()?;
    let schema_version = store.schema_version()?;
    let damaged_database = store.damaged().map(|p| p.display().to_string());
    let commit = Some(env!("GITMAMORU_COMMIT")).filter(|c| !c.is_empty()).map(str::to_owned);
    let version = env!("CARGO_PKG_VERSION").to_owned();
    Ok(AppInfo { name: APP_NAME.to_owned(), version, commit, schema_version, damaged_database })
}
