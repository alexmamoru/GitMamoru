use std::path::PathBuf;

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::Git;
use gitmamoru_core::git::staging::{self, CommitResult};
use tauri::State;

use super::{absolute_path, blocking};
use crate::state::AppState;

/// Runs a write operation on a repository under its exclusive lock.
async fn write<T: Send + 'static>(
    state: &State<'_, AppState>,
    path: String,
    work: impl FnOnce(&Git, &PathBuf) -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.write(&root);
        work(&git, &root)
    })
    .await
}

#[tauri::command]
pub async fn stage_paths(state: State<'_, AppState>, path: String, files: Vec<String>) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(staging::stage(git, root, &files)?)).await
}

#[tauri::command]
pub async fn unstage_paths(state: State<'_, AppState>, path: String, files: Vec<String>) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(staging::unstage(git, root, &files)?)).await
}

#[tauri::command]
pub async fn stage_all(state: State<'_, AppState>, path: String) -> Result<(), AppError> {
    write(&state, path, |git, root| Ok(staging::stage_all(git, root)?)).await
}

#[tauri::command]
pub async fn unstage_all(state: State<'_, AppState>, path: String) -> Result<(), AppError> {
    write(&state, path, |git, root| Ok(staging::unstage_all(git, root)?)).await
}

/// Throws away unstaged changes of the files. The UI asks for confirmation first.
#[tauri::command]
pub async fn discard_paths(state: State<'_, AppState>, path: String, files: Vec<String>) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(staging::discard(git, root, &files)?)).await
}

#[tauri::command]
pub async fn commit_create(
    state: State<'_, AppState>,
    path: String,
    message: String,
    amend: bool,
) -> Result<CommitResult, AppError> {
    write(&state, path, move |git, root| Ok(staging::commit(git, root, &message, amend)?)).await
}

/// Message of the last commit, to edit when amending.
#[tauri::command]
pub async fn commit_last_message(state: State<'_, AppState>, path: String) -> Result<Option<String>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(staging::last_message(&git, &root)?)
    })
    .await
}
