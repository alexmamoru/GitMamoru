//! Worktree manager (WT-1..6).

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::worktrees::{self, Worktree, WorktreeBranch};
use tauri::State;

use super::staging::write;
use super::{absolute_path, blocking};
use crate::state::AppState;

#[tauri::command]
pub async fn worktree_list(state: State<'_, AppState>, path: String) -> Result<Vec<Worktree>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let mut list = {
            let _guard = state.locks.read(&root);
            worktrees::without_changes(&git, &root)?
        };
        // Many can take long: staging here does not wait for them.
        worktrees::read_changes(&git, &mut list)?;
        Ok(list)
    })
    .await
}

#[tauri::command]
pub async fn worktree_add(
    state: State<'_, AppState>,
    path: String,
    target: String,
    branch: WorktreeBranch,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(worktrees::add(git, root, &target, &branch)?)).await
}

#[tauri::command]
pub async fn worktree_remove(state: State<'_, AppState>, path: String, target: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(worktrees::remove(git, root, &target)?)).await
}

#[tauri::command]
pub async fn worktree_prune(state: State<'_, AppState>, path: String) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(worktrees::prune(git, root)?)).await
}
