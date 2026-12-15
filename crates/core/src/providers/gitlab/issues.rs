//! Issues: list and search, details, create, edit, close and reopen,
//! assignees and labels, comments (GL-ISS-1..5).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::client::{GitlabClient, GitlabError};
use super::merge_requests::MrUser;
use super::projects::Paged;

/// Most comments read for one issue.
const MAX_NOTES: usize = 2000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Milestone {
    pub title: String,
}

/// An issue as listed and as shown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Issue {
    #[ts(type = "number")]
    pub id: u64,
    /// The number shown as `#iid`.
    #[ts(type = "number")]
    pub iid: u64,
    #[ts(type = "number")]
    pub project_id: u64,
    pub title: String,
    /// `opened` or `closed`.
    pub state: String,
    #[serde(default)]
    pub description: Option<String>,
    pub author: MrUser,
    #[serde(default)]
    pub assignees: Vec<MrUser>,
    #[serde(default)]
    pub labels: Vec<String>,
    pub web_url: String,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub closed_at: Option<String>,
    #[serde(default)]
    pub user_notes_count: u32,
    #[serde(default)]
    pub confidential: bool,
    #[serde(default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub milestone: Option<Milestone>,
}

/// A comment on an issue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Note {
    #[ts(type = "number")]
    pub id: u64,
    pub body: String,
    pub author: MrUser,
    #[serde(default)]
    pub created_at: Option<String>,
    /// GitLab's own notes ("changed the label", "closed"), shown smaller.
    #[serde(default)]
    pub system: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum IssueState {
    Opened,
    Closed,
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum IssueScope {
    All,
    CreatedByMe,
    AssignedToMe,
}

/// One page of a project's issues, most recently updated first (GL-ISS-1).
pub fn list(
    client: &GitlabClient,
    project: u64,
    state: IssueState,
    scope: IssueScope,
    search: &str,
    page: u32,
) -> Result<Paged<Issue>, GitlabError> {
    let mut query = vec![
        (
            "state",
            match state {
                IssueState::Opened => "opened",
                IssueState::Closed => "closed",
                IssueState::All => "all",
            },
        ),
        ("order_by", "updated_at"),
        ("sort", "desc"),
    ];
    match scope {
        IssueScope::All => {}
        IssueScope::CreatedByMe => query.push(("scope", "created_by_me")),
        IssueScope::AssignedToMe => query.push(("scope", "assigned_to_me")),
    }
    let search = search.trim();
    if !search.is_empty() {
        query.push(("search", search));
    }
    Ok(client.page(&format!("/projects/{project}/issues"), &query, page)?.into())
}

/// One issue (GL-ISS-5).
pub fn details(client: &GitlabClient, project: u64, iid: u64) -> Result<Issue, GitlabError> {
    client.get(&format!("/projects/{project}/issues/{iid}"), &[])
}

/// Its comments, oldest first, GitLab's own notes included (GL-ISS-4, 5).
pub fn notes(client: &GitlabClient, project: u64, iid: u64) -> Result<Vec<Note>, GitlabError> {
    let mut all = Vec::new();
    let mut page = 1;
    loop {
        let found = client.page(
            &format!("/projects/{project}/issues/{iid}/notes"),
            &[("sort", "asc"), ("order_by", "created_at")],
            page,
        )?;
        all.extend(found.items);
        match found.next {
            Some(next) if all.len() < MAX_NOTES => page = next,
            _ => return Ok(all),
        }
    }
}

/// Adds a comment (GL-ISS-4).
pub fn add_note(client: &GitlabClient, project: u64, iid: u64, body: &str) -> Result<Note, GitlabError> {
    #[derive(Serialize)]
    struct Body<'a> {
        body: &'a str,
    }
    let body = body.trim();
    if body.is_empty() || body.contains('\0') {
        return Err(GitlabError::InvalidInput("the comment is empty"));
    }
    client.send("POST", &format!("/projects/{project}/issues/{iid}/notes"), &Body { body })
}

/// What a new issue, or an edit of one, says (GL-ISS-2, 3). For an edit,
/// `None` leaves a field as it is.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IssueFields {
    pub title: Option<String>,
    pub description: Option<String>,
    #[ts(type = "number[] | null")]
    pub assignee_ids: Option<Vec<u64>>,
    pub labels: Option<Vec<String>>,
    pub confidential: Option<bool>,
    /// `YYYY-MM-DD`, or empty to clear it.
    pub due_date: Option<String>,
}

#[derive(Serialize)]
struct IssueBody<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    assignee_ids: Option<&'a [u64]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    labels: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    confidential: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    due_date: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    state_event: Option<&'static str>,
}

fn body(fields: &IssueFields, creating: bool) -> Result<IssueBody<'_>, GitlabError> {
    let title = fields.title.as_deref().map(str::trim);
    if creating && title.is_none_or(str::is_empty) {
        return Err(GitlabError::InvalidInput("an issue needs a title"));
    }
    if title.is_some_and(|t| t.is_empty() || t.chars().any(char::is_control)) {
        return Err(GitlabError::InvalidInput("invalid title"));
    }
    if fields.labels.as_ref().is_some_and(|labels| labels.iter().any(|l| l.contains(','))) {
        return Err(GitlabError::InvalidInput("a label name cannot contain a comma"));
    }
    let due = fields.due_date.as_deref().map(str::trim);
    if due.is_some_and(|d| !d.is_empty() && !is_date(d)) {
        return Err(GitlabError::InvalidInput("the due date is not YYYY-MM-DD"));
    }
    Ok(IssueBody {
        title,
        description: fields.description.as_deref(),
        assignee_ids: fields.assignee_ids.as_deref(),
        labels: fields.labels.as_ref().map(|labels| labels.join(",")),
        confidential: fields.confidential,
        due_date: due,
        state_event: None,
    })
}

fn is_date(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes.iter().enumerate().all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
}

/// Opens an issue (GL-ISS-2).
pub fn create(client: &GitlabClient, project: u64, fields: &IssueFields) -> Result<Issue, GitlabError> {
    client.send("POST", &format!("/projects/{project}/issues"), &body(fields, true)?)
}

/// Changes an issue (GL-ISS-2, 3).
pub fn update(client: &GitlabClient, project: u64, iid: u64, fields: &IssueFields) -> Result<Issue, GitlabError> {
    client.send("PUT", &format!("/projects/{project}/issues/{iid}"), &body(fields, false)?)
}

/// Closes or reopens an issue (GL-ISS-2).
pub fn set_open(client: &GitlabClient, project: u64, iid: u64, open: bool) -> Result<Issue, GitlabError> {
    let body = IssueBody {
        title: None,
        description: None,
        assignee_ids: None,
        labels: None,
        confidential: None,
        due_date: None,
        state_event: Some(if open { "reopen" } else { "close" }),
    };
    client.send("PUT", &format!("/projects/{project}/issues/{iid}"), &body)
}
