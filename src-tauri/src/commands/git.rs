use std::path::PathBuf;

use gitmamoru_core::app::GIT_EXECUTABLE_SETTING;
use gitmamoru_core::error::AppError;
use gitmamoru_core::git::config::{self, Identity, Scope};
use gitmamoru_core::git::detect::GitInfo;
use gitmamoru_core::git::repository;
use tauri::State;

use super::{absolute_path, blocking};
use crate::state::{AppState, detect_git};

/// The Git executable in use, or the error that prevents using one.
#[tauri::command]
pub async fn git_info(state: State<'_, AppState>) -> Result<GitInfo, AppError> {
    state.git_status()
}

/// Switches to another Git executable (`None`: `git` from `PATH`). The
/// current one stays in use if the new one is missing or too old.
#[tauri::command]
pub async fn git_configure(state: State<'_, AppState>, executable: Option<String>) -> Result<GitInfo, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let executable = executable.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
        let path: Option<PathBuf> = executable.as_deref().map(absolute_path).transpose()?;
        let (git, info) = detect_git(path.as_deref())?;
        let stored = serde_json::to_string(&executable).map_err(|e| AppError::internal(e.to_string()))?;
        state.store()?.set_setting(GIT_EXECUTABLE_SETTING, &stored)?;
        state.set_git(git, info.clone());
        Ok(info)
    })
    .await
}

/// The identity Git uses in a repository (`path`) or globally (`None`).
#[tauri::command]
pub async fn identity_get(state: State<'_, AppState>, path: Option<String>) -> Result<Identity, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        match path {
            Some(path) => {
                let root = absolute_path(&path)?;
                let _guard = state.locks.read(&root);
                Ok(config::identity_from(&config::list(&git, &root)?))
            }
            None => Ok(config::global_identity(&git)?),
        }
    })
    .await
}

/// Sets the identity for one repository (`path`) or globally (`None`).
/// Empty values remove the setting from that scope.
#[tauri::command]
pub async fn identity_set(
    state: State<'_, AppState>,
    path: Option<String>,
    name: String,
    email: String,
) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        match path {
            Some(path) => {
                let root = repository::inspect(&git, &absolute_path(&path)?)?.root;
                let root = PathBuf::from(root);
                let _guard = state.locks.write(&root);
                Ok(config::set_identity(&git, Scope::Local, &root, &name, &email)?)
            }
            None => Ok(config::set_identity(&git, Scope::Global, std::path::Path::new("/"), &name, &email)?),
        }
    })
    .await
}
