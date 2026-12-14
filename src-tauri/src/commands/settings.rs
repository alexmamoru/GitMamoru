use std::collections::HashMap;

use gitmamoru_core::error::AppError;
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn settings_load(
    state: State<'_, AppState>,
) -> Result<HashMap<String, String>, AppError> {
    Ok(state.store()?.load_settings()?)
}

#[tauri::command]
pub async fn settings_set(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> Result<(), AppError> {
    Ok(state.store()?.set_setting(&key, &value)?)
}
