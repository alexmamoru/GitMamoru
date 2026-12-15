//! Undo and redo of local operations (UNDO-1..4). The history itself lives in
//! the frontend for the session; these commands record and replay steps.

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::undo::{self, FileContent, RefState, UndoMode, UndoStep};
use tauri::State;

use super::staging::write;
use super::{absolute_path, blocking};
use crate::state::AppState;

/// HEAD and the local branches before an operation.
#[tauri::command]
pub async fn undo_snapshot(state: State<'_, AppState>, path: String) -> Result<RefState, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(undo::snapshot(&git, &root)?)
    })
    .await
}

/// What the operation changed since `before`; `None` when nothing did.
#[tauri::command]
pub async fn undo_finish(
    state: State<'_, AppState>,
    path: String,
    before: RefState,
) -> Result<Option<UndoStep>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(undo::finish(&git, &root, &before)?)
    })
    .await
}

/// Moves the repository from `expect` to `target`, refusing if it is not in `expect`.
#[tauri::command]
pub async fn undo_restore(
    state: State<'_, AppState>,
    path: String,
    expect: RefState,
    target: RefState,
    mode: UndoMode,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(undo::restore(git, root, &expect, &target, mode)?)).await
}

/// Stores the content of files about to be discarded; `None` when one of
/// them cannot be restored later (a folder or a symbolic link).
#[tauri::command]
pub async fn undo_files_snapshot(
    state: State<'_, AppState>,
    path: String,
    files: Vec<String>,
) -> Result<Option<Vec<FileContent>>, AppError> {
    write(&state, path, move |git, root| Ok(undo::files_snapshot(git, root, &files)?)).await
}

/// Puts files back to stored contents, refusing when they changed since.
#[tauri::command]
pub async fn undo_files_restore(
    state: State<'_, AppState>,
    path: String,
    expect: Vec<FileContent>,
    target: Vec<FileContent>,
) -> Result<(), AppError> {
    write(&state, path, move |git, root| Ok(undo::files_restore(git, root, &expect, &target)?)).await
}
