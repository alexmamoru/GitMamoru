use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::Git;
use gitmamoru_core::git::detect::{self, GitInfo};
use gitmamoru_core::git::watch::RepoWatch;
use gitmamoru_core::store::Store;
use gitmamoru_core::tasks::{RepoLocks, TaskManager};
use parking_lot::{Mutex, MutexGuard, RwLock};

/// The Git executable in use, or why there is none.
struct GitSlot {
    git: Option<Arc<Git>>,
    status: Result<GitInfo, AppError>,
}

/// State shared by all command handlers. Cloning is cheap: every field is shared.
#[derive(Clone)]
pub struct AppState {
    /// The application database, or the reason it could not be opened. The
    /// window still starts in that case so the failure is shown to the user.
    store: Arc<Result<Mutex<Store>, AppError>>,
    git: Arc<RwLock<GitSlot>>,
    pub tasks: Arc<TaskManager>,
    pub locks: Arc<RepoLocks>,
    pub watches: Arc<Mutex<HashMap<String, RepoWatch>>>,
}

/// Finds and checks a Git executable: the configured one, or `git` from `PATH`.
pub fn detect_git(configured: Option<&Path>) -> Result<(Git, GitInfo), AppError> {
    let git = Git::new(detect::locate(configured)?);
    let info = detect::inspect(&git)?;
    Ok((git, info))
}

impl AppState {
    pub fn new(store: Result<Store, AppError>, git: Result<(Git, GitInfo), AppError>, tasks: Arc<TaskManager>) -> Self {
        let slot = match git {
            Ok((git, info)) => GitSlot { git: Some(Arc::new(git)), status: Ok(info) },
            Err(error) => GitSlot { git: None, status: Err(error) },
        };
        Self {
            store: Arc::new(store.map(Mutex::new)),
            git: Arc::new(RwLock::new(slot)),
            tasks,
            locks: Arc::default(),
            watches: Arc::default(),
        }
    }

    pub fn store(&self) -> Result<MutexGuard<'_, Store>, AppError> {
        match &*self.store {
            Ok(store) => Ok(store.lock()),
            Err(err) => Err(err.clone()),
        }
    }

    /// The Git executable, or the error explaining why none is usable.
    pub fn git(&self) -> Result<Arc<Git>, AppError> {
        let slot = self.git.read();
        match (&slot.git, &slot.status) {
            (Some(git), _) => Ok(Arc::clone(git)),
            (None, Err(err)) => Err(err.clone()),
            (None, Ok(_)) => Err(AppError::internal("Git is not configured.")),
        }
    }

    pub fn git_status(&self) -> Result<GitInfo, AppError> {
        self.git.read().status.clone()
    }

    pub fn set_git(&self, git: Git, info: GitInfo) {
        *self.git.write() = GitSlot { git: Some(Arc::new(git)), status: Ok(info) };
    }
}
