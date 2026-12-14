//! Application-level information exposed to the frontend.

use serde::Serialize;
use ts_rs::TS;

pub const APP_NAME: &str = "GitMamoru";

/// File name of the application database inside the application data directory.
pub const DATABASE_FILE: &str = "gitmamoru.db";

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    /// Version of the application database schema currently applied.
    pub schema_version: u32,
}
