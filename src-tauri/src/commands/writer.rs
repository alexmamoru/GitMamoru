//! Writing with the user's own agent (AIW-1..6).

use gitmamoru_core::error::AppError;
use gitmamoru_core::writer::{self, WriteRequest, Written};
use tauri::State;

use super::{absolute_path, blocking};
use crate::state::AppState;

/// Asks the user's agent for a commit message, a merge request's title and
/// description, or an explanation.
#[tauri::command]
pub async fn agent_write(state: State<'_, AppState>, path: String, request: WriteRequest) -> Result<Written, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let git = state.git()?;
        let root = absolute_path(&path)?;
        // Only reading the repository; the lock is not held while the agent runs.
        let context = {
            let _guard = state.locks.read(&root);
            writer::context(&git, &root, &request.task, request.max_file_lines)?
        };
        let text = writer::prompt(&request.task, &request.global, &request.instructions, &context);
        let answer = writer::run_agent(&request.command, &root, &text, git.profile())?;
        if let writer::WriteTask::Resolve { conflicts, .. } = &request.task {
            let parts = writer::parse_resolutions(&answer, conflicts.len())?;
            return Ok(Written { title: String::new(), body: String::new(), parts });
        }
        Ok(writer::parse(&request.task, &answer))
    })
    .await
}
