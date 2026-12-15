//! Merge requests: list, details, commits, changes and approvals
//! (GL-MR-1, GL-MR-4, GL-MR-5).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::client::{GitlabClient, GitlabError, encode_path};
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
    /// Squash the commits when merging (the author's choice).
    #[serde(default)]
    pub squash: bool,
    /// Delete the source branch when merging (the author's choice).
    #[serde(default)]
    pub force_remove_source_branch: Option<bool>,
    /// What the current user may do (GL-API-11).
    #[serde(default)]
    pub user: Option<MrPermissions>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MrPermissions {
    #[serde(default)]
    pub can_merge: bool,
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
    /// Whether the current user may approve; `None` when the server does not say.
    pub user_can_approve: Option<bool>,
    pub user_has_approved: Option<bool>,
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

/// The changes as GitLab shows them by default ("target (HEAD)"): the
/// merge result (`refs/merge-requests/<iid>/merge`) against the target branch
/// it was made from. Unlike `base..head`, changes the target already has
/// (through another merge) are left out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HeadChanges {
    /// The target branch's commit the merge result was made on.
    pub target_sha: String,
    pub files: Vec<MrFile>,
}

/// `None` when GitLab has no merge result for the latest commit `head_sha`
/// (conflicts, or not computed yet): then only `base..head` can be shown.
pub fn head_files(
    client: &GitlabClient,
    project: u64,
    iid: u64,
    head_sha: &str,
) -> Result<Option<HeadChanges>, GitlabError> {
    #[derive(Deserialize)]
    struct Commit {
        id: String,
        #[serde(default)]
        parent_ids: Vec<String>,
    }
    #[derive(Deserialize)]
    struct Compare {
        #[serde(default)]
        diffs: Vec<MrFile>,
    }
    let merge_ref = encode_path(&format!("refs/merge-requests/{iid}/merge"));
    let merge: Commit = match client.get(&format!("/projects/{project}/repository/commits/{merge_ref}"), &[]) {
        Ok(commit) => commit,
        Err(GitlabError::NotFound) => return Ok(None),
        Err(error) => return Err(error),
    };
    let [target, source] = merge.parent_ids.as_slice() else { return Ok(None) };
    if source != head_sha {
        return Ok(None);
    }
    let found: Compare = client.get(
        &format!("/projects/{project}/repository/compare"),
        &[("from", target), ("to", &merge.id), ("straight", "true")],
    )?;
    Ok(Some(HeadChanges { target_sha: target.clone(), files: found.diffs }))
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
        #[serde(default)]
        user_can_approve: Option<bool>,
        #[serde(default)]
        user_has_approved: Option<bool>,
    }
    match client.get::<Answer>(&format!("/projects/{project}/merge_requests/{iid}/approvals"), &[]) {
        Ok(answer) => Ok(Some(Approvals {
            approved: answer.approved || (!answer.approved_by.is_empty() && answer.approvals_left == 0),
            approvals_required: answer.approvals_required,
            approvals_left: answer.approvals_left,
            approved_by: answer.approved_by.into_iter().map(|a| a.user).collect(),
            user_can_approve: answer.user_can_approve,
            user_has_approved: answer.user_has_approved,
        })),
        Err(GitlabError::NotFound | GitlabError::Forbidden(_)) => Ok(None),
        Err(error) => Err(error),
    }
}

/// A label of the project, for choosing labels (GL-MR-3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ProjectLabel {
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub text_color: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

/// The project's labels (group labels included), by name.
pub fn labels(client: &GitlabClient, project: u64) -> Result<Vec<ProjectLabel>, GitlabError> {
    let mut all: Vec<ProjectLabel> = Vec::new();
    let mut page = 1;
    loop {
        let found =
            client.page(&format!("/projects/{project}/labels"), &[("include_ancestor_groups", "true")], page)?;
        all.extend(found.items);
        match found.next {
            Some(next) if all.len() < MAX_FILES => page = next,
            _ => break,
        }
    }
    all.sort_by_key(|label| label.name.to_lowercase());
    Ok(all)
}

/// What a new merge request, or an edit of one, says (GL-MR-2, GL-MR-3).
/// For an edit, `None` leaves a field as it is.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MrFields {
    pub source_branch: Option<String>,
    pub target_branch: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    #[ts(type = "number[] | null")]
    pub assignee_ids: Option<Vec<u64>>,
    #[ts(type = "number[] | null")]
    pub reviewer_ids: Option<Vec<u64>>,
    pub labels: Option<Vec<String>>,
    pub remove_source_branch: Option<bool>,
    pub squash: Option<bool>,
}

/// The same, as GitLab takes it: snake case, labels comma-separated.
#[derive(Serialize)]
struct MrBody<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    source_branch: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    target_branch: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    assignee_ids: Option<&'a [u64]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reviewer_ids: Option<&'a [u64]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    labels: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    remove_source_branch: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    squash: Option<bool>,
}

impl<'a> From<&'a MrFields> for MrBody<'a> {
    fn from(fields: &'a MrFields) -> Self {
        Self {
            source_branch: fields.source_branch.as_deref(),
            target_branch: fields.target_branch.as_deref(),
            title: fields.title.as_deref(),
            description: fields.description.as_deref(),
            assignee_ids: fields.assignee_ids.as_deref(),
            reviewer_ids: fields.reviewer_ids.as_deref(),
            labels: fields.labels.as_ref().map(|labels| labels.join(",")),
            remove_source_branch: fields.remove_source_branch,
            squash: fields.squash,
        }
    }
}

fn check_fields(fields: &MrFields, creating: bool) -> Result<(), GitlabError> {
    let bad =
        |text: &Option<String>| text.as_deref().is_some_and(|t| t.trim().is_empty() || t.chars().any(char::is_control));
    if creating && (fields.source_branch.is_none() || fields.target_branch.is_none() || fields.title.is_none()) {
        return Err(GitlabError::InvalidInput("a merge request needs a source branch, a target branch and a title"));
    }
    if bad(&fields.source_branch) || bad(&fields.target_branch) || bad(&fields.title) {
        return Err(GitlabError::InvalidInput("invalid branch or title"));
    }
    if fields.labels.as_ref().is_some_and(|labels| labels.iter().any(|l| l.contains(','))) {
        return Err(GitlabError::InvalidInput("a label name cannot contain a comma"));
    }
    Ok(())
}

/// Opens a merge request (GL-MR-2).
pub fn create(client: &GitlabClient, project: u64, fields: &MrFields) -> Result<MergeRequest, GitlabError> {
    check_fields(fields, true)?;
    client.send("POST", &format!("/projects/{project}/merge_requests"), &MrBody::from(fields))
}

/// Changes a merge request (GL-MR-2, GL-MR-3).
pub fn update(client: &GitlabClient, project: u64, iid: u64, fields: &MrFields) -> Result<MergeRequest, GitlabError> {
    check_fields(fields, false)?;
    client.send("PUT", &format!("/projects/{project}/merge_requests/{iid}"), &MrBody::from(fields))
}

/// Closes or reopens a merge request (GL-MR-8).
pub fn set_open(client: &GitlabClient, project: u64, iid: u64, open: bool) -> Result<MergeRequest, GitlabError> {
    #[derive(Serialize)]
    struct Body {
        state_event: &'static str,
    }
    let body = Body { state_event: if open { "reopen" } else { "close" } };
    client.send("PUT", &format!("/projects/{project}/merge_requests/{iid}"), &body)
}

/// Approves a merge request, or takes the approval back (GL-MR-6).
pub fn approve(client: &GitlabClient, project: u64, iid: u64, approve: bool) -> Result<(), GitlabError> {
    let action = if approve { "approve" } else { "unapprove" };
    let _: serde_json::Value =
        client.send("POST", &format!("/projects/{project}/merge_requests/{iid}/{action}"), &serde_json::json!({}))?;
    Ok(())
}

/// How to merge (GL-MR-7).
#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all(deserialize = "camelCase", serialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MergeOptions {
    pub squash: bool,
    pub should_remove_source_branch: bool,
    /// The head the user saw; GitLab refuses the merge if the branch moved since.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha: Option<String>,
}

/// Merges a merge request (GL-MR-7).
pub fn merge(
    client: &GitlabClient,
    project: u64,
    iid: u64,
    options: &MergeOptions,
) -> Result<MergeRequest, GitlabError> {
    if options.sha.as_deref().is_some_and(|sha| !crate::git::is_object_id(sha)) {
        return Err(GitlabError::InvalidInput("invalid commit id"));
    }
    client.send("PUT", &format!("/projects/{project}/merge_requests/{iid}/merge"), options)
}

/// People who can be assigned or asked for a review, matching `search`
/// (first page; the search narrows it down) (GL-MR-3).
pub fn users(client: &GitlabClient, project: u64, search: &str) -> Result<Vec<MrUser>, GitlabError> {
    let search = search.trim();
    let query: Vec<(&str, &str)> = if search.is_empty() { Vec::new() } else { vec![("search", search)] };
    Ok(client.page(&format!("/projects/{project}/users"), &query, 1)?.items)
}
