use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use gitmamoru_core::app::{EVENT_REPO_CHANGED, OpenedRepository, RepoChanged, WatchStatus};
use gitmamoru_core::error::AppError;
use gitmamoru_core::git::clone::{self, CloneRequest};
use gitmamoru_core::git::config::{self, ConfigEntry};
use gitmamoru_core::git::remotes::{self, Remote};
use gitmamoru_core::git::repository::{self, RepositorySnapshot, STATUS_ENTRY_LIMIT};
use gitmamoru_core::git::{Git, init, watch};
use gitmamoru_core::store::repositories::{OpenTab, RepoGroup, RepositoryRecord};
use gitmamoru_core::tasks::{TaskKind, TaskSnapshot};
use tauri::{AppHandle, Emitter, State};

use super::{absolute_path, blocking};
use crate::state::AppState;

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX))
}

/// Inspects the repository at `path`, adds it to the dashboard and returns its state.
fn open(state: &AppState, git: &Git, path: &Path) -> Result<OpenedRepository, AppError> {
    let info = repository::inspect(git, path)?;
    let snapshot = {
        let _guard = state.locks.read(Path::new(&info.root));
        repository::snapshot_with_info(git, info, STATUS_ENTRY_LIMIT)?
    };
    let record = state.store()?.remember_repository(&snapshot.info.root, now())?;
    Ok(OpenedRepository { record, snapshot })
}

#[tauri::command]
pub async fn repos_list(state: State<'_, AppState>) -> Result<Vec<RepositoryRecord>, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.list_repositories()?)).await
}

/// Marks a repository as a favourite, or not (DASH-2).
#[tauri::command]
pub async fn repos_set_favorite(state: State<'_, AppState>, id: i64, favorite: bool) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.set_favorite(id, favorite)?)).await
}

/// Puts a repository in a dashboard group, or in none (DASH-3).
#[tauri::command]
pub async fn repos_set_group(state: State<'_, AppState>, id: i64, group: Option<i64>) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.set_group(id, group)?)).await
}

#[tauri::command]
pub async fn repo_groups_list(state: State<'_, AppState>) -> Result<Vec<RepoGroup>, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.list_groups()?)).await
}

#[tauri::command]
pub async fn repo_group_create(state: State<'_, AppState>, name: String) -> Result<RepoGroup, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.create_group(&name)?)).await
}

#[tauri::command]
pub async fn repo_group_rename(state: State<'_, AppState>, id: i64, name: String) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.rename_group(id, &name)?)).await
}

/// Deletes a group; its repositories stay on the dashboard without a group.
#[tauri::command]
pub async fn repo_group_delete(state: State<'_, AppState>, id: i64) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.delete_group(id)?)).await
}

/// Removes a repository from the dashboard. Its files are not touched (DASH-7).
#[tauri::command]
pub async fn repos_forget(state: State<'_, AppState>, id: i64) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        state.store()?.forget_repository(id)?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn repo_open(state: State<'_, AppState>, path: String) -> Result<OpenedRepository, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        open(&state, &git, &absolute_path(&path)?)
    })
    .await
}

/// Current state of a repository. `entry_limit` caps the status entries
/// (0 returns counts only, as the dashboard needs).
#[tauri::command]
pub async fn repo_snapshot(
    state: State<'_, AppState>,
    path: String,
    entry_limit: Option<u32>,
) -> Result<RepositorySnapshot, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let path = absolute_path(&path)?;
        let limit = entry_limit.map_or(STATUS_ENTRY_LIMIT, |n| usize::try_from(n).unwrap_or(STATUS_ENTRY_LIMIT));
        let _guard = state.locks.read(&path);
        Ok(repository::snapshot(&git, &path, limit.min(STATUS_ENTRY_LIMIT))?)
    })
    .await
}

#[tauri::command]
pub async fn repo_remotes(state: State<'_, AppState>, path: String) -> Result<Vec<Remote>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let path = absolute_path(&path)?;
        let _guard = state.locks.read(&path);
        Ok(remotes::list(&git, &path)?)
    })
    .await
}

/// Effective configuration of a repository, with secrets masked.
#[tauri::command]
pub async fn repo_config(state: State<'_, AppState>, path: String) -> Result<Vec<ConfigEntry>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let path = absolute_path(&path)?;
        let _guard = state.locks.read(&path);
        Ok(config::list(&git, &path)?)
    })
    .await
}

#[tauri::command]
pub async fn repo_init(
    state: State<'_, AppState>,
    directory: String,
    initial_branch: Option<String>,
) -> Result<OpenedRepository, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let directory = absolute_path(&directory)?;
        {
            let _guard = state.locks.write(&directory);
            init::init(&git, &directory, initial_branch.as_deref())?;
        }
        open(&state, &git, &directory)
    })
    .await
}

/// Starts a clone in the background and returns the task id. Mistakes in
/// the request are reported at once, before the task starts.
#[tauri::command]
pub async fn repo_clone(
    state: State<'_, AppState>,
    url: String,
    directory: String,
    branch: Option<String>,
) -> Result<u32, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let request = CloneRequest { url, directory: absolute_path(&directory)?, branch };
        clone::validate(&git, &request)?;
        let locks = state.locks.clone();
        let askpass = state.askpass.clone();
        let target = request.directory.to_string_lossy().into_owned();
        Ok(state.tasks.start(TaskKind::Clone, target, move |ctx| {
            let _guard = locks.write(&request.directory);
            let mut report = |progress| ctx.progress(progress);
            Ok(clone::clone(&git, &request, &ctx.cancel, &mut report, askpass.get())?)
        }))
    })
    .await
}

#[tauri::command]
pub async fn task_cancel(state: State<'_, AppState>, id: u32) -> Result<bool, AppError> {
    Ok(state.tasks.cancel(id))
}

#[tauri::command]
pub async fn tasks_running(state: State<'_, AppState>) -> Result<Vec<TaskSnapshot>, AppError> {
    Ok(state.tasks.running())
}

#[tauri::command]
pub async fn tabs_save(state: State<'_, AppState>, ids: Vec<i64>, active: Option<i64>) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.save_open_tabs(&ids, active)?)).await
}

#[tauri::command]
pub async fn tabs_load(state: State<'_, AppState>) -> Result<Vec<OpenTab>, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.load_open_tabs()?)).await
}

/// Starts watching a repository; `repo-changed` events follow its changes.
#[tauri::command]
pub async fn watch_start(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<WatchStatus, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let info = repository::inspect(&git, &absolute_path(&path)?)?;
        let root = info.root.clone();
        let payload = RepoChanged { path: root.clone() };
        let watched = watch::watch(
            (!info.is_bare).then(|| Path::new(&info.root)),
            Path::new(&info.git_dir),
            Path::new(&info.common_dir),
            move || {
                // The window may be closing; a lost notification is harmless then.
                let _ = app.emit(EVENT_REPO_CHANGED, &payload);
            },
        )
        .map_err(|e| AppError::internal("The repository cannot be watched for changes.").with_detail(e.to_string()))?;
        let status = WatchStatus { partial: watched.partial };
        state.watches.lock().insert(root, watched);
        Ok(status)
    })
    .await
}

#[tauri::command]
pub async fn watch_stop(state: State<'_, AppState>, path: String) -> Result<(), AppError> {
    let removed = state.watches.lock().remove(&path);
    // Dropping the watch stops it; do it outside the lock.
    drop(removed);
    Ok(())
}
