//! Application-level information exposed to the frontend.

use serde::Serialize;
use ts_rs::TS;

use crate::git::repository::RepositorySnapshot;
use crate::git::session::GraphInfo;
use crate::store::repositories::RepositoryRecord;

pub const APP_NAME: &str = "GitMamoru";

/// File name of the application database inside the application data directory.
pub const DATABASE_FILE: &str = "gitmamoru.db";

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppInfo {
    /// The damaged database that was replaced by a new one at this start.
    #[ts(optional)]
    pub damaged_database: Option<String>,
    pub name: String,
    pub version: String,
    /// Short id of the commit the build comes from; `None` when unknown.
    pub commit: Option<String>,
    /// Version of the application database schema currently applied.
    pub schema_version: u32,
}

/// Settings key of the configured Git executable (JSON string, or null for `PATH`).
pub const GIT_EXECUTABLE_SETTING: &str = "git.executable";

/// Event sent when a task starts, progresses or ends. Payload: `TaskSnapshot`.
pub const EVENT_TASK_UPDATED: &str = "task-updated";
/// Event sent when a watched repository changed on disk. Payload: `RepoChanged`.
pub const EVENT_REPO_CHANGED: &str = "repo-changed";
/// Event sent when Git or SSH asks the user something. Payload: `AskpassRequest`.
pub const EVENT_ASKPASS_REQUEST: &str = "askpass-request";
/// Event sent when a prompt is no longer waiting (answered or timed out). Payload: the id.
pub const EVENT_ASKPASS_CLOSED: &str = "askpass-closed";

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct OpenedRepository {
    pub record: RepositoryRecord,
    pub snapshot: RepositorySnapshot,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct RepoChanged {
    /// Root path of the repository, as in `RepositoryInfo.root`.
    pub path: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct WatchStatus {
    /// Some directories are not watched; changes there need a manual refresh.
    pub partial: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct GraphOpened {
    /// Id for `graph_rows` and related commands; invalid after `graph_close`
    /// or after another graph is opened for the same repository.
    pub session: u32,
    pub info: GraphInfo,
}
