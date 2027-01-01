use std::ops::ControlFlow;
use std::path::PathBuf;
use std::sync::Arc;

use gitmamoru_core::app::GraphOpened;
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::commit::{self, CommitDetails};
use gitmamoru_core::git::session::trace::BranchTrace;
use gitmamoru_core::git::session::{GraphPage, GraphQuery, GraphSession};
use parking_lot::{Mutex, MutexGuard};
use tauri::State;

use super::{absolute_path, blocking};
use crate::state::AppState;

fn session(state: &AppState, id: u32) -> Result<Arc<Mutex<GraphSession>>, AppError> {
    // A closed session is normal after a reload; the UI drops such answers.
    state.graphs.lock().get(id).ok_or_else(|| AppError::new(ErrorCode::InvalidInput, "The graph was closed."))
}

/// Starts loading the commit graph of a repository.
#[tauri::command]
pub async fn graph_open(state: State<'_, AppState>, path: String, query: GraphQuery) -> Result<GraphOpened, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root: PathBuf = absolute_path(&path)?;
        let (session, info) = GraphSession::start(&git, &root, &query)?;
        let id = state.graphs.lock().insert(path, session);
        Ok(GraphOpened { session: id, info })
    })
    .await
}

/// Rows `start..end` of a graph, reading more history as needed.
#[tauri::command]
pub async fn graph_rows(state: State<'_, AppState>, session: u32, start: u32, end: u32) -> Result<GraphPage, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let graph = self::session(&state, session)?;
        let mut graph = graph.lock();
        Ok(graph.rows(start as usize, end as usize)?)
    })
    .await
}

/// Index of the next (or previous) commit matching the graph filter.
#[tauri::command]
pub async fn graph_find(
    state: State<'_, AppState>,
    session: u32,
    from: Option<u32>,
    forward: bool,
) -> Result<Option<u32>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let graph = self::session(&state, session)?;
        let mut graph = graph.lock();
        Ok(graph.find_match(from.map(|f| f as usize), forward)?)
    })
    .await
}

/// Row index of a commit, e.g. to show a branch selected in the side panel.
#[tauri::command]
pub async fn graph_locate(state: State<'_, AppState>, session: u32, oid: String) -> Result<Option<u32>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let graph = self::session(&state, session)?;
        let mut from = 0;
        loop {
            let mut part = graph.lock();
            let found = part.locate_part(&oid, &mut from)?;
            // Rows asked for meanwhile come first.
            MutexGuard::unlock_fair(part);
            if let ControlFlow::Break(found) = found {
                return Ok(found);
            }
        }
    })
    .await
}

/// The branch a commit belongs to, where it was created and merged (GRAPH-15).
#[tauri::command]
pub async fn graph_trace_branch(
    state: State<'_, AppState>,
    session: u32,
    oid: String,
    branch: Option<String>,
) -> Result<Option<BranchTrace>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let graph = self::session(&state, session)?;
        let mut graph = graph.lock();
        Ok(graph.trace_branch(&oid, branch.as_deref())?)
    })
    .await
}

/// Closes a graph and stops its `git log`.
#[tauri::command]
pub async fn graph_close(state: State<'_, AppState>, session: u32) -> Result<(), AppError> {
    let removed = state.graphs.lock().get(session);
    state.graphs.lock().remove(session);
    // The session, and with it the git process, is dropped outside the lock.
    drop(removed);
    Ok(())
}

#[tauri::command]
pub async fn commit_details(state: State<'_, AppState>, path: String, oid: String) -> Result<CommitDetails, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let _guard = state.locks.read(&root);
        Ok(commit::details(&git, &root, &oid)?)
    })
    .await
}

/// Whether the repository has Git's commit-graph cache (PERF-11).
#[tauri::command]
pub async fn graph_has_commit_graph(state: State<'_, AppState>, path: String) -> Result<bool, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        let info = gitmamoru_core::git::repository::inspect(&git, &root)?;
        Ok(gitmamoru_core::git::commit_graph::has_commit_graph(std::path::Path::new(&info.common_dir)))
    })
    .await
}

/// Writes Git's commit-graph cache, so long histories open fast (PERF-11).
#[tauri::command]
pub async fn graph_write_commit_graph(state: State<'_, AppState>, path: String) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        // Only objects/info changes; the history and working tree stay as they are.
        let _guard = state.locks.read(&root);
        Ok(gitmamoru_core::git::commit_graph::write_commit_graph(&git, &root)?)
    })
    .await
}
