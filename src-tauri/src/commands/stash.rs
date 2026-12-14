use gitmamoru_core::error::AppError;
use gitmamoru_core::git::stash::{self, StashEntry, StashRequest};
use tauri::State;

use super::staging::write;
use super::{absolute_path, blocking};
use crate::state::AppState;

/// Stashes of a repository, newest first.
#[tauri::command]
pub async fn stash_list(state: State<'_, AppState>, path: String) -> Result<Vec<StashEntry>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(stash::list(&git, &root)?)
    })
    .await
}

#[tauri::command]
pub async fn stash_push(state: State<'_, AppState>, path: String, request: StashRequest) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(stash::push(git, root, &request)?)).await
}

#[tauri::command]
pub async fn stash_apply(state: State<'_, AppState>, path: String, oid: String, index: bool) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(stash::apply(git, root, &oid, index)?)).await
}

#[tauri::command]
pub async fn stash_pop(state: State<'_, AppState>, path: String, oid: String, index: bool) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(stash::pop(git, root, &oid, index)?)).await
}

/// Deletes a stash. The UI asks for confirmation first.
#[tauri::command]
pub async fn stash_drop(state: State<'_, AppState>, path: String, oid: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(stash::drop(git, root, &oid)?)).await
}
