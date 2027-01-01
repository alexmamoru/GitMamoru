//! Merge requests (GL-MR-1..8).

use serde::{Deserialize, Serialize};

use super::client::{GitlabClient, PER_PAGE, project_path};
use crate::providers::error::ProviderError;
use crate::providers::http::encode_path;
use crate::providers::model::{
    Approvals, HeadChanges, MergeOptions, MergeRequest, MergeRequestDetails, MrCommit, MrFields, MrFile, MrScope,
    MrState, Paged, ProjectLabel, User,
};

/// Most changed files (and commits, labels) read for one merge request.
const MAX_FILES: usize = 3000;

/// One page of a project's merge requests, most recently updated first
/// (GL-MR-1). `me` is the account's user name, for `ReviewRequested`.
pub fn list(
    client: &GitlabClient,
    project: &str,
    state: MrState,
    scope: MrScope,
    search: &str,
    me: &str,
    page: u32,
) -> Result<Paged<MergeRequest>, ProviderError> {
    let state = match state {
        MrState::Opened => "opened",
        MrState::Merged => "merged",
        MrState::Closed => "closed",
        MrState::All => "all",
    };
    let mut query = vec![("state", state), ("order_by", "updated_at"), ("sort", "desc")];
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
    Ok(client.page(&format!("/projects/{}/merge_requests", project_path(project)?), &query, page, PER_PAGE)?.into())
}

/// One merge request (GL-MR-4).
pub fn details(client: &GitlabClient, project: &str, iid: u64) -> Result<MergeRequestDetails, ProviderError> {
    client.get(&format!("/projects/{}/merge_requests/{iid}", project_path(project)?), &[])
}

/// Its commits, newest first (GL-MR-5).
pub fn commits(client: &GitlabClient, project: &str, iid: u64) -> Result<Vec<MrCommit>, ProviderError> {
    client.all(&format!("/projects/{}/merge_requests/{iid}/commits", project_path(project)?), &[], MAX_FILES)
}

/// Its changed files (GL-MR-5). `/diffs` (GitLab 15.7+) is paginated; older
/// servers only have `/changes` (GL-API-5).
pub fn files(client: &GitlabClient, project: &str, iid: u64) -> Result<Vec<MrFile>, ProviderError> {
    let path = project_path(project)?;
    match client.all::<MrFile>(&format!("/projects/{path}/merge_requests/{iid}/diffs"), &[], MAX_FILES) {
        Err(ProviderError::NotFound) => {
            #[derive(Deserialize)]
            struct Changes {
                #[serde(default)]
                changes: Vec<MrFile>,
            }
            let found: Changes = client.get(&format!("/projects/{path}/merge_requests/{iid}/changes"), &[])?;
            Ok(found.changes)
        }
        other => other,
    }
}

/// The changes as GitLab shows them by default ("target (HEAD)"): the merge
/// result (`refs/merge-requests/<iid>/merge`) against the target branch it
/// was made from. `None` when GitLab has no merge result for the latest
/// commit `head_sha` (conflicts, or not computed yet): then only
/// `base..head` can be shown.
pub fn head_files(
    client: &GitlabClient,
    project: &str,
    iid: u64,
    head_sha: &str,
) -> Result<Option<HeadChanges>, ProviderError> {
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
    let path = project_path(project)?;
    let merge_ref = encode_path(&format!("refs/merge-requests/{iid}/merge"));
    let merge: Commit = match client.get(&format!("/projects/{path}/repository/commits/{merge_ref}"), &[]) {
        Ok(commit) => commit,
        Err(ProviderError::NotFound) => return Ok(None),
        Err(error) => return Err(error),
    };
    let [target, source] = merge.parent_ids.as_slice() else { return Ok(None) };
    if source != head_sha {
        return Ok(None);
    }
    let found: Compare = client.get(
        &format!("/projects/{path}/repository/compare"),
        &[("from", target), ("to", &merge.id), ("straight", "true")],
    )?;
    Ok(Some(HeadChanges { target_sha: target.clone(), files: found.diffs }))
}

/// Who approved and how many approvals are still needed (GL-MR-5). `None`
/// where the server does not say (some editions and versions).
pub fn approvals(client: &GitlabClient, project: &str, iid: u64) -> Result<Option<Approvals>, ProviderError> {
    #[derive(Deserialize)]
    struct Approver {
        user: User,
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
    let path = format!("/projects/{}/merge_requests/{iid}/approvals", project_path(project)?);
    match client.get::<Answer>(&path, &[]) {
        Ok(answer) => Ok(Some(Approvals {
            approved: answer.approved || (!answer.approved_by.is_empty() && answer.approvals_left == 0),
            approvals_required: answer.approvals_required,
            approvals_left: answer.approvals_left,
            approved_by: answer.approved_by.into_iter().map(|a| a.user).collect(),
            user_can_approve: answer.user_can_approve,
            user_has_approved: answer.user_has_approved,
        })),
        Err(ProviderError::NotFound | ProviderError::Forbidden(_)) => Ok(None),
        Err(error) => Err(error),
    }
}

/// The project's labels (group labels included), by name (GL-MR-3).
pub fn labels(client: &GitlabClient, project: &str) -> Result<Vec<ProjectLabel>, ProviderError> {
    let path = format!("/projects/{}/labels", project_path(project)?);
    let mut all: Vec<ProjectLabel> = client.all(&path, &[("include_ancestor_groups", "true")], MAX_FILES)?;
    all.sort_by_key(|label| label.name.to_lowercase());
    Ok(all)
}

/// GitLab's user ids are numbers.
pub(super) fn numeric_ids(ids: Option<&Vec<String>>) -> Result<Option<Vec<u64>>, ProviderError> {
    ids.map(|ids| ids.iter().map(|id| id.parse().map_err(|_| ProviderError::InvalidInput("invalid user"))).collect())
        .transpose()
}

/// The fields as GitLab takes them: snake case, labels comma-separated.
#[derive(Serialize)]
struct MrBody<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    source_branch: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    target_branch: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    assignee_ids: Option<Vec<u64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reviewer_ids: Option<Vec<u64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    labels: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    remove_source_branch: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    squash: Option<bool>,
}

fn body(fields: &MrFields, creating: bool) -> Result<MrBody<'_>, ProviderError> {
    fields.check(creating)?;
    // GitLab marks drafts by the title.
    let title = match (&fields.title, fields.draft) {
        (Some(title), Some(true)) if creating && !title.trim_start().to_lowercase().starts_with("draft:") => {
            Some(format!("Draft: {title}"))
        }
        (title, _) => title.clone(),
    };
    Ok(MrBody {
        source_branch: fields.source_branch.as_deref(),
        target_branch: fields.target_branch.as_deref(),
        title,
        description: fields.description.as_deref(),
        assignee_ids: numeric_ids(fields.assignee_ids.as_ref())?,
        reviewer_ids: numeric_ids(fields.reviewer_ids.as_ref())?,
        labels: fields.labels.as_ref().map(|labels| labels.join(",")),
        remove_source_branch: fields.remove_source_branch,
        squash: fields.squash,
    })
}

/// Opens a merge request (GL-MR-2).
pub fn create(client: &GitlabClient, project: &str, fields: &MrFields) -> Result<MergeRequest, ProviderError> {
    let body = body(fields, true)?;
    client.send("POST", &format!("/projects/{}/merge_requests", project_path(project)?), &body)
}

/// Changes a merge request (GL-MR-2, GL-MR-3).
pub fn update(
    client: &GitlabClient,
    project: &str,
    iid: u64,
    fields: &MrFields,
) -> Result<MergeRequest, ProviderError> {
    let body = body(fields, false)?;
    client.send("PUT", &format!("/projects/{}/merge_requests/{iid}", project_path(project)?), &body)
}

/// Closes or reopens a merge request (GL-MR-8).
pub fn set_open(client: &GitlabClient, project: &str, iid: u64, open: bool) -> Result<MergeRequest, ProviderError> {
    let body = serde_json::json!({ "state_event": if open { "reopen" } else { "close" } });
    client.send("PUT", &format!("/projects/{}/merge_requests/{iid}", project_path(project)?), &body)
}

/// Approves a merge request, or takes the approval back (GL-MR-6).
pub fn approve(client: &GitlabClient, project: &str, iid: u64, approve: bool) -> Result<(), ProviderError> {
    let action = if approve { "approve" } else { "unapprove" };
    let path = format!("/projects/{}/merge_requests/{iid}/{action}", project_path(project)?);
    let _: serde_json::Value = client.send("POST", &path, &serde_json::json!({}))?;
    Ok(())
}

/// Merges a merge request (GL-MR-7). GitLab uses the project's merge method;
/// `squash` is the only choice.
pub fn merge(
    client: &GitlabClient,
    project: &str,
    iid: u64,
    options: &MergeOptions,
) -> Result<MergeRequest, ProviderError> {
    options.check()?;
    let mut body = serde_json::json!({
        "squash": options.squash,
        "should_remove_source_branch": options.should_remove_source_branch,
    });
    if let Some(sha) = &options.sha {
        body["sha"] = serde_json::Value::String(sha.clone());
    }
    client.send("PUT", &format!("/projects/{}/merge_requests/{iid}/merge", project_path(project)?), &body)
}

/// People who can be assigned or asked for a review, matching `search`
/// (first page; the search narrows it down) (GL-MR-3).
pub fn users(client: &GitlabClient, project: &str, search: &str) -> Result<Vec<User>, ProviderError> {
    let search = search.trim();
    let query: Vec<(&str, &str)> = if search.is_empty() { Vec::new() } else { vec![("search", search)] };
    Ok(client.page(&format!("/projects/{}/users", project_path(project)?), &query, 1, PER_PAGE)?.items)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drafts_are_marked_by_the_title() {
        let fields = MrFields {
            source_branch: Some("f".into()),
            target_branch: Some("main".into()),
            title: Some("Add x".into()),
            draft: Some(true),
            assignee_ids: Some(vec!["7".into()]),
            ..Default::default()
        };
        let body = body(&fields, true).unwrap();
        assert_eq!(body.title.as_deref(), Some("Draft: Add x"));
        assert_eq!(body.assignee_ids, Some(vec![7]));
        let bad = MrFields { assignee_ids: Some(vec!["{uuid}".into()]), ..Default::default() };
        assert!(super::body(&bad, false).is_err());
    }
}
