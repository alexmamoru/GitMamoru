use gitmamoru_core::error::AppError;
use gitmamoru_core::git::blob::{self, FileVersion, ImageData};
use gitmamoru_core::git::diff::{self, DiffRequest, FileDiff, HunkSelection};
use tauri::State;

use super::{absolute_path, blocking};
use crate::state::AppState;

#[tauri::command]
pub async fn diff_file(state: State<'_, AppState>, path: String, request: DiffRequest) -> Result<FileDiff, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(diff::file_diff(&git, &root, &request)?)
    })
    .await
}

/// Stages (unstaged diff) or unstages (staged diff) the selected hunks or lines.
#[tauri::command]
pub async fn diff_apply(
    state: State<'_, AppState>,
    path: String,
    request: DiffRequest,
    fingerprint: String,
    selection: Vec<HunkSelection>,
) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.write(&root);
        Ok(diff::apply_selection(&git, &root, &request, &fingerprint, &selection)?)
    })
    .await
}

#[tauri::command]
pub async fn file_image(
    state: State<'_, AppState>,
    path: String,
    file: String,
    version: FileVersion,
) -> Result<Option<ImageData>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(blob::image(&git, &root, &file, &version)?)
    })
    .await
}
