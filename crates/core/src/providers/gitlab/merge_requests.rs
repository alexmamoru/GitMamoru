//! Merge requests: list, details, commits, changes and approvals
//! (GL-MR-1, GL-MR-4, GL-MR-5).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::client::{GitlabClient, GitlabError};
use super::projects::Paged;

/// Most changed files read for one merge request.
const MAX_FILES: usize = 3000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MrUser {
    #[ts(type = "number")]
    pub id: u64,
    pub username: String,
    pub name: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
}

/// A merge request as listed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MergeRequest {
    #[ts(type = "number")]
    pub id: u64,
    /// The number shown as `!iid`.
    #[ts(type = "number")]
    pub iid: u64,
    #[ts(type = "number")]
    pub project_id: u64,
    pub title: String,
    /// `opened`, `closed`, `locked` or `merged`.
    pub state: String,
    /// Draft (formerly "work in progress").
    #[serde(default)]
    pub draft: bool,
    pub author: MrUser,
    pub source_branch: String,
    pub target_branch: String,
    #[serde(default)]
    #[ts(type = "number | null")]
    pub source_project_id: Option<u64>,
    #[serde(default)]
    #[ts(type = "number | null")]
    pub target_project_id: Option<u64>,
    pub web_url: String,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(default)]
    pub user_notes_count: u32,
    #[serde(default)]
    pub has_conflicts: bool,
    /// GitLab 15.6+: `mergeable`, `ci_must_pass`, `not_approved`, …
    #[serde(default)]
    pub detailed_merge_status: Option<String>,
    #[serde(default)]
    pub assignees: Vec<MrUser>,
    #[serde(default)]
    pub reviewers: Vec<MrUser>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct PipelineInfo {
    #[ts(type = "number")]
    pub id: u64,
    /// `success`, `failed`, `running`, `pending`, `canceled`, `skipped`, `manual`, …
    pub status: String,
    #[serde(default)]
    pub web_url: Option<String>,
}

/// The commits a merge request compares: its changes are `base..head`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct DiffRefs {
    pub base_sha: String,
    pub head_sha: String,
    pub start_sha: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MergeRequestDetails {
    #[serde(flatten)]
    #[ts(flatten)]
    pub summary: MergeRequest,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub head_pipeline: Option<PipelineInfo>,
    #[serde(default)]
    pub diff_refs: Option<DiffRefs>,
    /// GitLab sends a string ("12", or "1000+").
    #[serde(default)]
    pub changes_count: Option<String>,
    #[serde(default)]
    pub merged_by: Option<MrUser>,
    #[serde(default)]
    pub merged_at: Option<String>,
    #[serde(default)]
    pub closed_at: Option<String>,
    #[serde(default)]
    pub sha: Option<String>,
    #[serde(default)]
    pub merge_commit_sha: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MrCommit {
    pub id: String,
    pub short_id: String,
    pub title: String,
    #[serde(default)]
    pub author_name: String,
    #[serde(default)]
    pub author_email: String,
    #[serde(default)]
    pub authored_date: Option<String>,
}

/// A changed file of a merge request (its diff is read locally, or not shown).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MrFile {
    pub old_path: String,
    pub new_path: String,
    #[serde(default)]
    pub new_file: bool,
    #[serde(default)]
    pub renamed_file: bool,
    #[serde(default)]
    pub deleted_file: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Approvals {
    pub approved: bool,
    pub approvals_required: u32,
    pub approvals_left: u32,
    pub approved_by: Vec<MrUser>,
}

/// One merge request with its approvals, as the frontend shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MergeRequestView {
    pub details: MergeRequestDetails,
    pub approvals: Option<Approvals>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum MrState {
    Opened,
    Merged,
    Closed,
    All,
}

/// Whose merge requests: everyone's, or the user's in some role.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum MrScope {
    All,
    CreatedByMe,
    AssignedToMe,
    ReviewRequested,
}

/// One page of a project's merge requests, most recently updated first
/// (GL-MR-1). `me` is the account's user name, for `ReviewRequested`.
pub fn list(
    client: &GitlabClient,
    project: u64,
    state: MrState,
    scope: MrScope,
    search: &str,
    me: &str,
    page: u32,
) -> Result<Paged<MergeRequest>, GitlabError> {
    let mut query = vec![
        (
            "state",
            match state {
                MrState::Opened => "opened",
                MrState::Merged => "merged",
                MrState::Closed => "closed",
                MrState::All => "all",
            },
        ),
        ("order_by", "updated_at"),
        ("sort", "desc"),
    ];
    match scope {
        MrScope::All => {}
        MrScope::CreatedByMe => query.push(("scope", "created_by_me")),
        MrScope::AssignedToMe => query.push(("scope", "assigned_to_me")),
        MrScope::ReviewRequested => query.push(("reviewer_username", me)),
    }
    let search = search.trim();
    if !search.is_empty() {
        query.push(("search", search));
    }
    Ok(client.page(&format!("/projects/{project}/merge_requests"), &query, page)?.into())
}

/// One merge request (GL-MR-4).
pub fn details(client: &GitlabClient, project: u64, iid: u64) -> Result<MergeRequestDetails, GitlabError> {
    client.get(&format!("/projects/{project}/merge_requests/{iid}"), &[])
}

/// Its commits, newest first (GL-MR-5).
pub fn commits(client: &GitlabClient, project: u64, iid: u64) -> Result<Vec<MrCommit>, GitlabError> {
    let mut all = Vec::new();
    let mut page = 1;
    loop {
        let found = client.page(&format!("/projects/{project}/merge_requests/{iid}/commits"), &[], page)?;
        all.extend(found.items);
        match found.next {
            Some(next) if all.len() < MAX_FILES => page = next,
            _ => return Ok(all),
        }
    }
}

/// Its changed files (GL-MR-5). `/diffs` (GitLab 15.7+) is paginated; older
/// servers only have `/changes` (GL-API-5).
pub fn files(client: &GitlabClient, project: u64, iid: u64) -> Result<Vec<MrFile>, GitlabError> {
    let mut all: Vec<MrFile> = Vec::new();
    let mut page = 1;
    loop {
        let found = match client.page::<MrFile>(&format!("/projects/{project}/merge_requests/{iid}/diffs"), &[], page) {
            Ok(found) => found,
            Err(GitlabError::NotFound) if page == 1 => return changes(client, project, iid),
            Err(error) => return Err(error),
        };
        all.extend(found.items);
        match found.next {
            Some(next) if all.len() < MAX_FILES => page = next,
            _ => return Ok(all),
        }
    }
}

fn changes(client: &GitlabClient, project: u64, iid: u64) -> Result<Vec<MrFile>, GitlabError> {
    #[derive(Deserialize)]
    struct Changes {
        #[serde(default)]
        changes: Vec<MrFile>,
    }
    let found: Changes = client.get(&format!("/projects/{project}/merge_requests/{iid}/changes"), &[])?;
    Ok(found.changes)
}

/// Who approved and how many approvals are still needed (GL-MR-5). `None`
/// where the server does not say (some editions and versions).
pub fn approvals(client: &GitlabClient, project: u64, iid: u64) -> Result<Option<Approvals>, GitlabError> {
    #[derive(Deserialize)]
    struct Approver {
        user: MrUser,
    }
    #[derive(Deserialize)]
    struct Answer {
        #[serde(default)]
        approved: bool,
        #[serde(default)]
        approvals_required: u32,
        #[serde(default)]
        approvals_left: u32,
        #[serde(default)]
        approved_by: Vec<Approver>,
    }
    match client.get::<Answer>(&format!("/projects/{project}/merge_requests/{iid}/approvals"), &[]) {
        Ok(answer) => Ok(Some(Approvals {
            approved: answer.approved || (!answer.approved_by.is_empty() && answer.approvals_left == 0),
            approvals_required: answer.approvals_required,
            approvals_left: answer.approvals_left,
            approved_by: answer.approved_by.into_iter().map(|a| a.user).collect(),
        })),
        Err(GitlabError::NotFound | GitlabError::Forbidden(_)) => Ok(None),
        Err(error) => Err(error),
    }
}
