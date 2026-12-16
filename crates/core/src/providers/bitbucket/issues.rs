//! Issues of repositories with Bitbucket's issue tracker on (GL-ISS-1..5,
//! PRV-6). Bitbucket's states (`new`, `open`, `on hold`, `resolved`, …) are
//! shown as open or closed; an issue has one assignee and no labels.

use serde::Deserialize;

use super::client::{BitbucketClient, PER_PAGE, repo_path};
use super::types::{BbUser, Links};
use crate::providers::error::ProviderError;
use crate::providers::model::{Issue, IssueFields, IssueScope, IssueState, Milestone, Note, Paged, check_comment};

/// Most comments read for one issue.
const MAX_NOTES: usize = 2000;
/// Bitbucket's states that count as open.
const OPEN: &str = "(state = \"new\" OR state = \"open\" OR state = \"on hold\")";

#[derive(Debug, Deserialize)]
struct Content {
    #[serde(default)]
    raw: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Named {
    name: String,
}

#[derive(Debug, Deserialize)]
struct BbIssue {
    id: u64,
    title: String,
    state: String,
    #[serde(default)]
    content: Option<Content>,
    #[serde(default)]
    reporter: Option<BbUser>,
    #[serde(default)]
    assignee: Option<BbUser>,
    #[serde(default)]
    links: Links,
    #[serde(default)]
    created_on: Option<String>,
    #[serde(default)]
    updated_on: Option<String>,
    #[serde(default)]
    milestone: Option<Named>,
}

fn is_open(state: &str) -> bool {
    matches!(state, "new" | "open" | "on hold")
}

impl BbIssue {
    fn into_issue(self, project: &str) -> Issue {
        let open = is_open(&self.state);
        let author = self.reporter.map(Into::into).unwrap_or(crate::providers::model::User {
            id: String::new(),
            username: String::new(),
            name: String::new(),
            avatar_url: None,
            web_url: None,
        });
        Issue {
            id: self.id,
            iid: self.id,
            project_id: project.to_owned(),
            title: self.title,
            state: if open { "opened" } else { "closed" }.to_owned(),
            description: self.content.and_then(|c| c.raw).filter(|d| !d.is_empty()),
            author,
            assignees: self.assignee.into_iter().map(Into::into).collect(),
            labels: Vec::new(),
            web_url: self
                .links
                .html
                .href
                .unwrap_or_else(|| format!("https://bitbucket.org/{project}/issues/{}", self.id)),
            created_at: self.created_on,
            closed_at: if open { None } else { self.updated_on.clone() },
            updated_at: self.updated_on,
            user_notes_count: 0,
            confidential: false,
            due_date: None,
            milestone: self.milestone.map(|m| Milestone { title: m.name }),
        }
    }
}

fn quoted(text: &str) -> String {
    format!("\"{}\"", text.replace(['"', '\\'], ""))
}

/// One page of a repository's issues, most recently updated first
/// (GL-ISS-1). `me` is the account's UUID.
pub fn list(
    client: &BitbucketClient,
    project: &str,
    state: IssueState,
    scope: IssueScope,
    search: &str,
    me: &str,
    page: u32,
) -> Result<Paged<Issue>, ProviderError> {
    let mut filters = Vec::new();
    match state {
        IssueState::Opened => filters.push(OPEN.to_owned()),
        IssueState::Closed => filters.push(format!("NOT {OPEN}")),
        IssueState::All => {}
    }
    match scope {
        IssueScope::All => {}
        IssueScope::CreatedByMe => filters.push(format!("reporter.uuid = {}", quoted(me))),
        IssueScope::AssignedToMe => filters.push(format!("assignee.uuid = {}", quoted(me))),
    }
    let search = search.trim();
    if !search.is_empty() {
        filters.push(format!("title ~ {}", quoted(search)));
    }
    let q = filters.join(" AND ");
    let mut query = vec![("sort", "-updated_on")];
    if !q.is_empty() {
        query.push(("q", &q));
    }
    let found = client.page::<BbIssue>(&format!("{}/issues", repo_path(project)?), &query, page, PER_PAGE)?;
    Ok(Paged {
        items: found.items.into_iter().map(|i| i.into_issue(project)).collect(),
        next: found.next,
        total: found.total,
    })
}

/// One issue (GL-ISS-5).
pub fn details(client: &BitbucketClient, project: &str, iid: u64) -> Result<Issue, ProviderError> {
    let issue: BbIssue = client.get(&format!("{}/issues/{iid}", repo_path(project)?), &[])?;
    Ok(issue.into_issue(project))
}

#[derive(Deserialize)]
struct Comment {
    id: u64,
    #[serde(default)]
    content: Option<Content>,
    #[serde(default)]
    user: Option<BbUser>,
    #[serde(default)]
    created_on: Option<String>,
}

fn note(comment: Comment) -> Option<Note> {
    let body = comment.content.and_then(|c| c.raw).filter(|b| !b.is_empty())?;
    Some(Note { id: comment.id, body, author: comment.user?.into(), created_at: comment.created_on, system: false })
}

/// Its comments, oldest first (GL-ISS-4); changes without text are left out.
pub fn notes(client: &BitbucketClient, project: &str, iid: u64) -> Result<Vec<Note>, ProviderError> {
    let found: Vec<Comment> = client.all(&format!("{}/issues/{iid}/comments", repo_path(project)?), &[], MAX_NOTES)?;
    Ok(found.into_iter().filter_map(note).collect())
}

/// Adds a comment (GL-ISS-4).
pub fn add_note(client: &BitbucketClient, project: &str, iid: u64, body: &str) -> Result<Note, ProviderError> {
    let body = check_comment(body)?;
    let path = format!("{}/issues/{iid}/comments", repo_path(project)?);
    let comment: Comment = client.send("POST", &path, &serde_json::json!({ "content": { "raw": body } }))?;
    note(comment).ok_or_else(|| ProviderError::Unexpected("the comment came back empty".into()))
}

/// The fields Bitbucket takes: one assignee, no labels, confidentiality or
/// due date.
fn body(fields: &IssueFields, creating: bool) -> Result<serde_json::Map<String, serde_json::Value>, ProviderError> {
    let (title, _) = fields.check(creating)?;
    let mut body = serde_json::Map::new();
    if let Some(title) = title {
        body.insert("title".into(), title.into());
    }
    if let Some(description) = &fields.description {
        body.insert("content".into(), serde_json::json!({ "raw": description }));
    }
    if let Some(assignees) = &fields.assignee_ids {
        let assignee = assignees.first().map_or(serde_json::Value::Null, |uuid| serde_json::json!({ "uuid": uuid }));
        body.insert("assignee".into(), assignee);
    }
    Ok(body)
}

/// Opens an issue (GL-ISS-2, 3).
pub fn create(client: &BitbucketClient, project: &str, fields: &IssueFields) -> Result<Issue, ProviderError> {
    let body = body(fields, true)?;
    let issue: BbIssue = client.send("POST", &format!("{}/issues", repo_path(project)?), &body)?;
    Ok(issue.into_issue(project))
}

/// Changes an issue (GL-ISS-2, 3).
pub fn update(client: &BitbucketClient, project: &str, iid: u64, fields: &IssueFields) -> Result<Issue, ProviderError> {
    let body = body(fields, false)?;
    let issue: BbIssue = client.send("PUT", &format!("{}/issues/{iid}", repo_path(project)?), &body)?;
    Ok(issue.into_issue(project))
}

/// Resolves or reopens an issue (GL-ISS-2).
pub fn set_open(client: &BitbucketClient, project: &str, iid: u64, open: bool) -> Result<Issue, ProviderError> {
    let body = serde_json::json!({ "state": if open { "open" } else { "resolved" } });
    let issue: BbIssue = client.send("PUT", &format!("{}/issues/{iid}", repo_path(project)?), &body)?;
    Ok(issue.into_issue(project))
}
