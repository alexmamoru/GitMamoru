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

use std::path::PathBuf;

use gitmamoru_core::error::{AppError, ErrorCode};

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
