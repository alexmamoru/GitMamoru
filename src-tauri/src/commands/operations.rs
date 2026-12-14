use gitmamoru_core::error::AppError;
use gitmamoru_core::git::conflicts::{self, ConflictVersions, Side};
use gitmamoru_core::git::operations::{self, MergeMode, ResetMode, Step};
use tauri::State;

use super::staging::write;
use super::{absolute_path, blocking};
use crate::state::AppState;

#[tauri::command]
pub async fn op_merge(
    state: State<'_, AppState>,
    path: String,
    target: String,
    mode: MergeMode,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(operations::merge(git, root, &target, mode)?)).await
}

#[tauri::command]
pub async fn op_rebase(state: State<'_, AppState>, path: String, onto: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(operations::rebase(git, root, &onto)?)).await
}

#[tauri::command]
pub async fn op_cherry_pick(
    state: State<'_, AppState>,
    path: String,
    oid: String,
    merge_commit: bool,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(operations::cherry_pick(git, root, &oid, merge_commit)?)).await
}

#[tauri::command]
pub async fn op_revert(
    state: State<'_, AppState>,
    path: String,
    oid: String,
    merge_commit: bool,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(operations::revert(git, root, &oid, merge_commit)?)).await
}

/// Moves the current branch. A hard reset is confirmed in the UI first (COMMIT-9).
#[tauri::command]
pub async fn op_reset(state: State<'_, AppState>, path: String, oid: String, mode: ResetMode) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(operations::reset(git, root, &oid, mode)?)).await
}

/// Continues, skips or aborts the operation in progress.
#[tauri::command]
pub async fn op_step(state: State<'_, AppState>, path: String, step: Step) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(operations::step(git, root, step)?)).await
}

#[tauri::command]
pub async fn conflict_versions(
    state: State<'_, AppState>,
    path: String,
    file: String,
) -> Result<ConflictVersions, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(conflicts::versions(&git, &root, &file)?)
    })
    .await
}

#[tauri::command]
pub async fn conflict_take(state: State<'_, AppState>, path: String, file: String, side: Side) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(conflicts::take(git, root, &file, side)?)).await
}

/// Saves the resolved text and marks the file resolved.
#[tauri::command]
pub async fn conflict_save(
    state: State<'_, AppState>,
    path: String,
    file: String,
    content: String,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(conflicts::save(git, root, &file, &content)?)).await
}
