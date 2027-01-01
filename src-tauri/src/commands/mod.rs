pub mod app;
pub mod branches;
#[cfg(feature = "window")]
pub mod dialogs;
pub mod diff;
pub mod git;
pub mod graph;
pub mod history;
pub mod hosting;
pub mod locales;
#[cfg(feature = "window")]
pub mod menu;
pub mod operations;
pub mod patches;
pub mod profiles;
pub mod repositories;
pub mod settings;
pub mod staging;
pub mod stash;
pub mod sync;
pub mod system;
pub mod tags;
pub mod terminal;
pub mod undo;
pub mod updates;
pub mod worktrees;
pub mod writer;

use std::ffi::OsStr;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::Git;
use tauri::State;

use crate::state::AppState;

/// Runs blocking work (Git processes, database, file system) off the async
/// runtime, so the UI never waits on it (EXEC-8).
pub async fn blocking<T, F>(work: F) -> Result<T, AppError>
where
    F: FnOnce() -> Result<T, AppError> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|err| AppError::internal("A background operation failed.").with_detail(err.to_string()))?
}

/// Validates a path received from the frontend.
pub fn absolute_path(path: &str) -> Result<PathBuf, AppError> {
    let path = PathBuf::from(path);
    if path.is_absolute() {
        Ok(path)
    } else {
        Err(AppError::new(ErrorCode::InvalidInput, "The path must be absolute."))
    }
}

/// Runs a write operation on a repository under its exclusive lock.
pub async fn write<T: Send + 'static>(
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

/// Reads from a repository; staging and committing wait until it is done.
pub async fn read<T: Send + 'static>(
    state: &State<'_, AppState>,
    path: String,
    work: impl FnOnce(&Git, &PathBuf) -> Result<T, AppError> + Send + 'static,
) -> Result<T, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        work(&git, &root)
    })
    .await
}

/// Starts a program of the desktop and does not wait for it.
pub fn launch<A: AsRef<OsStr>>(program: &str, args: impl IntoIterator<Item = A>) -> Result<(), AppError> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| AppError::internal(format!("Could not start {program}.")).with_detail(err.to_string()))?;
    // The helper ends once the application is started.
    std::thread::spawn(move || child.wait());
    Ok(())
}
