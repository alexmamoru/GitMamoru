//! File history (HIST-1..5) and blame (BLAME-1..4).

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::blob::FileVersion;
use gitmamoru_core::git::history::{self, Blame, FileCommit};
use gitmamoru_core::platform::OPEN;
use tauri::State;

use super::{absolute_path, blocking};
use crate::state::AppState;

#[tauri::command]
pub async fn file_history(state: State<'_, AppState>, path: String, file: String) -> Result<Vec<FileCommit>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(history::file_history(&git, &root, &file)?)
    })
    .await
}

/// Blame of the working tree file, or of the file at commit `rev`.
#[tauri::command]
pub async fn file_blame(
    state: State<'_, AppState>,
    path: String,
    file: String,
    rev: Option<String>,
) -> Result<Blame, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(history::blame(&git, &root, &file, rev.as_deref())?)
    })
    .await
}

/// Blame of one side of a diff, for its annotations.
#[tauri::command]
pub async fn file_annotate(
    state: State<'_, AppState>,
    path: String,
    file: String,
    version: FileVersion,
    old_path: Option<String>,
    parents: Vec<String>,
) -> Result<Blame, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(history::blame_version(&git, &root, &file, &version, old_path.as_deref(), &parents)?)
    })
    .await
}

/// Opens the file as it was at `rev` with the desktop's default application
/// (HIST-3). The copy is written to a private temporary folder, read-only,
/// named after the commit so it is not mistaken for the working file.
#[tauri::command]
pub async fn file_version_open(
    state: State<'_, AppState>,
    path: String,
    rev: String,
    file: String,
) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let content = {
            let _guard = state.locks.read(&root);
            history::file_at(&git, &root, &rev, &file)?
        };
        let name = std::path::Path::new(&file)
            .file_name()
            .map_or_else(|| "file".to_owned(), |n| n.to_string_lossy().into_owned());
        let dir = std::env::temp_dir().join("gitmamoru-versions").join(rev.get(..10).unwrap_or(&rev));
        std::fs::create_dir_all(&dir).map_err(|err| AppError::from(gitmamoru_core::git::GitError::Io(err)))?;
        let target = dir.join(&name);
        let io = |err: std::io::Error| AppError::from(gitmamoru_core::git::GitError::Io(err));
        if target.exists() {
            let mut permissions = std::fs::metadata(&target).map_err(io)?.permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            permissions.set_readonly(false);
            std::fs::set_permissions(&target, permissions).map_err(io)?;
        }
        std::fs::write(&target, content).map_err(io)?;
        let mut permissions = std::fs::metadata(&target).map_err(io)?.permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&target, permissions).map_err(io)?;
        let mut child = std::process::Command::new(OPEN)
            .arg(&target)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|err| AppError::internal(format!("Could not start {OPEN}.")).with_detail(err.to_string()))?;
        std::thread::spawn(move || child.wait());
        Ok(())
    })
    .await
}

/// Compares two branches, tags or commits, or one with the working tree (CMP-1..5).
#[tauri::command]
pub async fn compare_refs(
    state: State<'_, AppState>,
    path: String,
    base: String,
    target: Option<String>,
) -> Result<gitmamoru_core::git::compare::Comparison, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(gitmamoru_core::git::compare::compare(&git, &root, &base, target.as_deref())?)
    })
    .await
}

/// Reads a working tree file for editing (EDIT-1, EDIT-3): the text, or why
/// it cannot be edited.
#[tauri::command]
pub async fn file_read_text(
    path: String,
    file: String,
) -> Result<Result<gitmamoru_core::git::edit::TextFile, gitmamoru_core::git::edit::NotEditable>, AppError> {
    blocking(move || {
        let root = absolute_path(&path)?;
        Ok(gitmamoru_core::git::edit::read(&root, &file)?)
    })
    .await
}

/// Saves edited text in place (EDIT-2); refused (`stale`) when the file changed
/// on disk since `expected`, unless `expected` is `None`. Returns the new version.
#[tauri::command]
pub async fn file_write_text(
    state: State<'_, AppState>,
    path: String,
    file: String,
    content: String,
    line_ending: gitmamoru_core::git::edit::LineEnding,
    bom: bool,
    expected: Option<String>,
) -> Result<String, AppError> {
    super::staging::write(&state, path, move |_git, root| {
        Ok(gitmamoru_core::git::edit::write(root, &file, &content, line_ending, bom, expected.as_deref())?)
    })
    .await
}

/// Which of these commits the repository has.
#[tauri::command]
pub async fn commits_present(
    state: State<'_, AppState>,
    path: String,
    oids: Vec<String>,
) -> Result<Vec<bool>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(history::commits_present(&git, &root, &oids)?)
    })
    .await
}

/// The tree merging `theirs` into `ours` gives, to show a merge request's
/// changes as GitLab does; `None` on conflicts.
#[tauri::command]
pub async fn merge_preview(
    state: State<'_, AppState>,
    path: String,
    ours: String,
    theirs: String,
) -> Result<Option<String>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(gitmamoru_core::git::conflict_check::merge_preview(&git, &root, &ours, &theirs)?)
    })
    .await
}
