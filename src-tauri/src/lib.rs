//! Tauri shell. It wires the window to `gitmamoru-core` and holds no logic of
//! its own: command handlers convert arguments, call the core and return.

mod commands;
mod state;

use gitmamoru_core::app::DATABASE_FILE;
use gitmamoru_core::store::Store;
use tauri::Manager;

use crate::state::AppState;

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let store = Store::open(&data_dir.join(DATABASE_FILE))?;
            app.manage(AppState::new(store));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![commands::app::app_info])
        .run(tauri::generate_context!())
        .expect("failed to start GitMamoru");
}
