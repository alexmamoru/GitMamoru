//! Tauri shell. It wires the window to `gitmamoru-core` and holds no logic of
//! its own: command handlers convert arguments, call the core and return.

mod commands;
mod state;

use std::path::Path;

use gitmamoru_core::app::DATABASE_FILE;
use gitmamoru_core::error::AppError;
use gitmamoru_core::store::Store;
use tauri::Manager;

use crate::state::AppState;

fn open_store(data_dir: &Path) -> Result<Store, AppError> {
    std::fs::create_dir_all(data_dir)?;
    Ok(Store::open(&data_dir.join(DATABASE_FILE))?)
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let store = open_store(&app.path().app_data_dir()?);
            app.manage(AppState::new(store));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::settings::settings_load,
            commands::settings::settings_set,
            commands::locales::locales_load_user,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start GitMamoru");
}
