//! Issues and their comments (GL-ISS-1..5).

use serde::Serialize;

use super::client::{GitlabClient, project_path};
use crate::providers::error::ProviderError;
use crate::providers::model::{Issue, IssueFields, IssueScope, IssueState, Note, Paged, check_comment};

/// Most comments read for one issue.
const MAX_NOTES: usize = 2000;

/// One page of a project's issues, most recently updated first (GL-ISS-1).
pub fn list(
    client: &GitlabClient,
    project: &str,
    state: IssueState,
    scope: IssueScope,
    search: &str,
    page: u32,
) -> Result<Paged<Issue>, ProviderError> {
    let state = match state {
        IssueState::Opened => "opened",
        IssueState::Closed => "closed",
        IssueState::All => "all",
    };
    let mut query = vec![("state", state), ("order_by", "updated_at"), ("sort", "desc")];
    match scope {
        IssueScope::All => {}
        IssueScope::CreatedByMe => query.push(("scope", "created_by_me")),
        IssueScope::AssignedToMe => query.push(("scope", "assigned_to_me")),
    }
    let search = search.trim();
    if !search.is_empty() {
        query.push(("search", search));
    }
    Ok(client.page(&format!("/projects/{}/issues", project_path(project)?), &query, page)?.into())
}

/// One issue (GL-ISS-5).
pub fn details(client: &GitlabClient, project: &str, iid: u64) -> Result<Issue, ProviderError> {
    client.get(&format!("/projects/{}/issues/{iid}", project_path(project)?), &[])
}

/// Its comments and system notes, oldest first (GL-ISS-4).
pub fn notes(client: &GitlabClient, project: &str, iid: u64) -> Result<Vec<Note>, ProviderError> {
    let path = format!("/projects/{}/issues/{iid}/notes", project_path(project)?);
    client.all(&path, &[("sort", "asc"), ("order_by", "created_at")], MAX_NOTES)
}

/// Adds a comment (GL-ISS-4).
pub fn add_note(client: &GitlabClient, project: &str, iid: u64, body: &str) -> Result<Note, ProviderError> {
    let body = check_comment(body)?;
    let path = format!("/projects/{}/issues/{iid}/notes", project_path(project)?);
    client.send("POST", &path, &serde_json::json!({ "body": body }))
}

#[derive(Serialize)]
struct IssueBody<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    assignee_ids: Option<Vec<u64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    labels: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    confidential: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    due_date: Option<&'a str>,
}

fn body(fields: &IssueFields, creating: bool) -> Result<IssueBody<'_>, ProviderError> {
    let (title, due_date) = fields.check(creating)?;
    let assignee_ids = fields
        .assignee_ids
        .as_ref()
        .map(|ids| ids.iter().map(|id| id.parse().map_err(|_| ProviderError::InvalidInput("invalid user"))).collect())
        .transpose()?;
    Ok(IssueBody {
        title,
        description: fields.description.as_deref(),
        assignee_ids,
        labels: fields.labels.as_ref().map(|labels| labels.join(",")),
        confidential: fields.confidential,
        due_date,
    })
}

/// Opens an issue (GL-ISS-2, 3).
pub fn create(client: &GitlabClient, project: &str, fields: &IssueFields) -> Result<Issue, ProviderError> {
    let body = body(fields, true)?;
    client.send("POST", &format!("/projects/{}/issues", project_path(project)?), &body)
}

/// Changes an issue (GL-ISS-2, 3).
pub fn update(client: &GitlabClient, project: &str, iid: u64, fields: &IssueFields) -> Result<Issue, ProviderError> {
    let body = body(fields, false)?;
    client.send("PUT", &format!("/projects/{}/issues/{iid}", project_path(project)?), &body)
}

/// Closes or reopens an issue (GL-ISS-2).
pub fn set_open(client: &GitlabClient, project: &str, iid: u64, open: bool) -> Result<Issue, ProviderError> {
    let body = serde_json::json!({ "state_event": if open { "reopen" } else { "close" } });
    client.send("PUT", &format!("/projects/{}/issues/{iid}", project_path(project)?), &body)
}
