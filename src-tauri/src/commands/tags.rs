use gitmamoru_core::error::AppError;
use gitmamoru_core::git::tags::{self, TagDetails, TagRequest};
use tauri::State;

use super::staging::write;
use super::sync::{Lock, start};
use super::{absolute_path, blocking};
use crate::state::AppState;
use gitmamoru_core::tasks::TaskKind;

#[tauri::command]
pub async fn tag_create(state: State<'_, AppState>, path: String, request: TagRequest) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(tags::create(git, root, &request)?)).await
}

/// Deletes a local tag. The UI asks for confirmation first.
#[tauri::command]
pub async fn tag_delete(state: State<'_, AppState>, path: String, name: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(tags::delete(git, root, &name)?)).await
}

#[tauri::command]
pub async fn tag_details(state: State<'_, AppState>, path: String, name: String) -> Result<TagDetails, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(tags::details(&git, &root, &name)?)
    })
    .await
}

/// Pushes a tag as a background task; returns the task id.
#[tauri::command]
pub async fn tag_push(state: State<'_, AppState>, path: String, remote: String, name: String) -> Result<u32, AppError> {
    start(&state, TaskKind::Push, path, Lock::Shared, true, move |git, root, run| {
        tags::push(git, root, &remote, &name, run)
    })
}

/// Deletes a tag on a remote as a background task. The UI asks first.
#[tauri::command]
pub async fn tag_delete_remote(
    state: State<'_, AppState>,
    path: String,
    remote: String,
    name: String,
) -> Result<u32, AppError> {
    start(&state, TaskKind::Push, path, Lock::Shared, true, move |git, root, run| {
        tags::delete_remote(git, root, &remote, &name, run)
    })
}
