//! Tauri shell. It wires the window to `gitmamoru-core` and holds no logic of
//! its own: command handlers convert arguments, call the core and return.

mod commands;
mod state;

use std::path::{Path, PathBuf};

use gitmamoru_core::app::{DATABASE_FILE, EVENT_TASK_UPDATED, GIT_EXECUTABLE_SETTING};
use gitmamoru_core::error::AppError;
use gitmamoru_core::store::Store;
use gitmamoru_core::tasks::TaskManager;
use tauri::{Emitter, Manager};

use crate::state::{AppState, detect_git};

fn open_store(data_dir: &Path) -> Result<Store, AppError> {
    std::fs::create_dir_all(data_dir)?;
    Ok(Store::open(&data_dir.join(DATABASE_FILE))?)
}

/// The Git executable chosen in the settings, if any.
fn configured_git(store: &Result<Store, AppError>) -> Option<PathBuf> {
    let settings = store.as_ref().ok()?.load_settings().ok()?;
    let value: Option<String> = serde_json::from_str(settings.get(GIT_EXECUTABLE_SETTING)?).ok()?;
    value.map(PathBuf::from)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let store = open_store(&app.path().app_data_dir()?);
            let git = detect_git(configured_git(&store).as_deref());
            let handle = app.handle().clone();
            let tasks = TaskManager::new(move |snapshot| {
                // Only fails while the window is closing.
                let _ = handle.emit(EVENT_TASK_UPDATED, snapshot);
            });
            app.manage(AppState::new(store, git, tasks));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::settings::settings_load,
            commands::settings::settings_set,
            commands::locales::locales_load_user,
            commands::git::git_info,
            commands::git::git_configure,
            commands::git::identity_get,
            commands::git::identity_set,
            commands::repositories::repos_list,
            commands::repositories::repos_forget,
            commands::repositories::repo_open,
            commands::repositories::repo_snapshot,
            commands::repositories::repo_remotes,
            commands::repositories::repo_config,
            commands::repositories::repo_init,
            commands::repositories::repo_clone,
            commands::repositories::task_cancel,
            commands::repositories::tasks_running,
            commands::repositories::tabs_save,
            commands::repositories::tabs_load,
            commands::repositories::watch_start,
            commands::repositories::watch_stop,
            commands::system::pick_directory,
            commands::graph::graph_open,
            commands::graph::graph_rows,
            commands::graph::graph_find,
            commands::graph::graph_locate,
            commands::graph::graph_close,
            commands::graph::commit_details,
            commands::branches::branch_create,
            commands::branches::branch_checkout,
            commands::branches::branch_checkout_remote,
            commands::branches::branch_checkout_detached,
            commands::branches::branch_rename,
            commands::branches::branch_delete,
            commands::branches::branch_set_upstream,
            commands::diff::diff_file,
            commands::diff::diff_apply,
            commands::diff::file_image,
            commands::staging::stage_paths,
            commands::staging::unstage_paths,
            commands::staging::stage_all,
            commands::staging::unstage_all,
            commands::staging::discard_paths,
            commands::staging::commit_create,
            commands::staging::commit_last_message,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start GitMamoru");
}
