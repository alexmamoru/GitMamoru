use std::path::{Path, PathBuf};

use gitmamoru_core::error::AppError;
use gitmamoru_core::git::sync::{self, PullMode, PushRequest, RemoteRun};
use gitmamoru_core::git::{Git, GitError};
use gitmamoru_core::tasks::{TaskContext, TaskKind};
use tauri::State;

use super::{absolute_path, blocking};
use crate::state::AppState;

/// How a remote task holds the repository lock. Pull changes the working
/// tree; fetch and push only move refs, which Git locks by itself, so the
/// window keeps refreshing while they wait on the network or a prompt.
#[derive(Clone, Copy)]
pub(super) enum Lock {
    Shared,
    Exclusive,
}

pub(super) fn start(
    state: &State<'_, AppState>,
    kind: TaskKind,
    path: String,
    lock: Lock,
    interactive: bool,
    work: impl FnOnce(&Git, &Path, RemoteRun<'_>) -> Result<(), GitError> + Send + 'static,
) -> Result<u32, AppError> {
    let state = state.inner().clone();
    let git = state.git()?;
    let root = absolute_path(&path)?;
    let target = root.to_string_lossy().into_owned();
    let (locks, remote_locks) = (state.locks.clone(), state.remote_locks.clone());
    // A background fetch may use a connected account but never asks the user:
    // what only they know makes Git and SSH fail instead.
    let askpass = state.askpass.get().map(|env| if interactive { env.clone() } else { env.quiet() });
    Ok(state.tasks.start(kind, target, move |ctx: &TaskContext| {
        let (_shared, _exclusive) = match lock {
            Lock::Shared => (Some(remote_locks.read(&root)), None),
            Lock::Exclusive => (None, Some(remote_locks.write(&root))),
        };
        let _repository = matches!(lock, Lock::Exclusive).then(|| locks.write(&root));
        let mut report = |progress| ctx.progress(progress);
        let run = RemoteRun { askpass: askpass.as_ref(), cancel: &ctx.cancel, on_progress: &mut report };
        Ok(work(&git, &root, run)?)
    }))
}

#[tauri::command]
pub async fn remote_fetch(
    state: State<'_, AppState>,
    path: String,
    remote: Option<String>,
    prune: bool,
    interactive: bool,
) -> Result<u32, AppError> {
    start(&state, TaskKind::Fetch, path, Lock::Shared, interactive, move |git, root, run| {
        sync::fetch(git, root, remote.as_deref(), prune, run)
    })
}

#[tauri::command]
pub async fn remote_pull(state: State<'_, AppState>, path: String, mode: PullMode) -> Result<u32, AppError> {
    start(&state, TaskKind::Pull, path, Lock::Exclusive, true, move |git, root, run| sync::pull(git, root, mode, run))
}

/// Fast-forwards a local branch that is not checked out to its upstream.
#[tauri::command]
pub async fn remote_pull_branch(state: State<'_, AppState>, path: String, branch: String) -> Result<u32, AppError> {
    start(&state, TaskKind::Pull, path, Lock::Exclusive, true, move |git, root, run| {
        sync::pull_branch(git, root, &branch, run)
    })
}

#[tauri::command]
pub async fn remote_push(state: State<'_, AppState>, path: String, request: PushRequest) -> Result<u32, AppError> {
    start(&state, TaskKind::Push, path, Lock::Shared, true, move |git, root, run| sync::push(git, root, &request, run))
}

#[tauri::command]
pub async fn remote_branch_delete(
    state: State<'_, AppState>,
    path: String,
    remote: String,
    branch: String,
) -> Result<u32, AppError> {
    start(&state, TaskKind::Push, path, Lock::Shared, true, move |git, root, run| {
        sync::delete_remote_branch(git, root, &remote, &branch, run)
    })
}

async fn edit(
    state: &State<'_, AppState>,
    path: String,
    work: impl FnOnce(&Git, &PathBuf) -> Result<(), GitError> + Send + 'static,
) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _remote = state.remote_locks.write(&root);
        let _guard = state.locks.write(&root);
        Ok(work(&git, &root)?)
    })
    .await
}

#[tauri::command]
pub async fn remote_add(state: State<'_, AppState>, path: String, name: String, url: String) -> Result<(), AppError> {
    edit(&state, path, move |git, root| sync::add_remote(git, root, &name, &url)).await
}

#[tauri::command]
pub async fn remote_set_url(
    state: State<'_, AppState>,
    path: String,
    name: String,
    url: String,
    push: bool,
) -> Result<(), AppError> {
    edit(&state, path, move |git, root| sync::set_remote_url(git, root, &name, &url, push)).await
}

#[tauri::command]
pub async fn remote_rename(state: State<'_, AppState>, path: String, old: String, new: String) -> Result<(), AppError> {
    edit(&state, path, move |git, root| sync::rename_remote(git, root, &old, &new)).await
}

#[tauri::command]
pub async fn remote_remove(state: State<'_, AppState>, path: String, name: String) -> Result<(), AppError> {
    edit(&state, path, move |git, root| sync::remove_remote(git, root, &name)).await
}

/// The user's answer to a prompt; `None` cancels it.
#[tauri::command]
pub async fn askpass_answer(state: State<'_, AppState>, id: u32, answer: Option<String>) -> Result<(), AppError> {
    if let Some(sender) = state.prompts.lock().remove(&id) {
        let _ = sender.send(answer);
    }
    Ok(())
}
