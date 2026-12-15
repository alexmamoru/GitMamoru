use std::path::PathBuf;

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::Git;
use gitmamoru_core::git::branches;
use tauri::State;

use super::{absolute_path, blocking};
use crate::state::AppState;

async fn write<T: Send + 'static>(
    state: &State<'_, AppState>,
    path: String,
    work: impl FnOnce(&Git, &PathBuf) -> Result<T, gitmamoru_core::git::GitError> + Send + 'static,
) -> Result<T, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.write(&root);
        Ok(work(&git, &root)?)
    })
    .await
}

#[tauri::command]
pub async fn branch_create(
    state: State<'_, AppState>,
    path: String,
    name: String,
    start: Option<String>,
    checkout: bool,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| branches::create(git, root, &name, start.as_deref(), checkout)).await
}

#[tauri::command]
pub async fn branch_checkout(state: State<'_, AppState>, path: String, name: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| branches::checkout(git, root, &name)).await
}

#[tauri::command]
pub async fn branch_checkout_remote(
    state: State<'_, AppState>,
    path: String,
    remote_branch: String,
    local: String,
) -> Result<branches::RemoteCheckout, AppError> {
    write(&state, path, move |git, root| branches::checkout_remote(git, root, &remote_branch, &local)).await
}

#[tauri::command]
pub async fn branch_checkout_detached(state: State<'_, AppState>, path: String, oid: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| branches::checkout_detached(git, root, &oid)).await
}

#[tauri::command]
pub async fn branch_rename(state: State<'_, AppState>, path: String, old: String, new: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| branches::rename(git, root, &old, &new)).await
}

#[tauri::command]
pub async fn branch_delete(
    state: State<'_, AppState>,
    path: String,
    name: String,
    force: bool,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| branches::delete(git, root, &name, force)).await
}

#[tauri::command]
pub async fn branch_set_upstream(
    state: State<'_, AppState>,
    path: String,
    branch: String,
    upstream: Option<String>,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| branches::set_upstream(git, root, &branch, upstream.as_deref())).await
}

/// Fast-forwards a branch that is not checked out to another local branch.
#[tauri::command]
pub async fn branch_fast_forward(
    state: State<'_, AppState>,
    path: String,
    branch: String,
    to: String,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| branches::fast_forward_branch(git, root, &branch, &to)).await
}
