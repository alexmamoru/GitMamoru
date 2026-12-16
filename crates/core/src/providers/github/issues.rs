//! Issues and their comments (GL-ISS-1..5, PRV-5).

use serde::Deserialize;

use super::client::{GithubClient, PER_PAGE, repo_path};
use super::types::{GhLabel, GhMilestone, GhUser, open_state};
use crate::providers::error::ProviderError;
use crate::providers::model::{Issue, IssueFields, IssueScope, IssueState, Milestone, Note, Paged, check_comment};

/// Most comments read for one issue.
const MAX_NOTES: usize = 2000;

#[derive(Debug, Deserialize)]
struct GhIssue {
    id: u64,
    number: u64,
    title: String,
    state: String,
    #[serde(default)]
    body: Option<String>,
    user: GhUser,
    #[serde(default)]
    assignees: Vec<GhUser>,
    #[serde(default)]
    labels: Vec<GhLabel>,
    html_url: String,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
    #[serde(default)]
    closed_at: Option<String>,
    #[serde(default)]
    comments: u32,
    #[serde(default)]
    milestone: Option<GhMilestone>,
    /// Set on pull requests, which GitHub lists with the issues.
    #[serde(default)]
    pull_request: Option<serde_json::Value>,
}

impl GhIssue {
    fn into_issue(self, project: &str) -> Issue {
        Issue {
            id: self.id,
            iid: self.number,
            project_id: project.to_owned(),
            title: self.title,
            state: open_state(&self.state),
            description: self.body,
            author: self.user.into(),
            assignees: self.assignees.into_iter().map(Into::into).collect(),
            labels: self.labels.into_iter().map(|l| l.name).collect(),
            web_url: self.html_url,
            created_at: self.created_at,
            updated_at: self.updated_at,
            closed_at: self.closed_at,
            user_notes_count: self.comments,
            confidential: false,
            due_date: None,
            milestone: self.milestone.map(|m| Milestone { title: m.title }),
        }
    }
}

/// One page of a repository's issues, most recently updated first
/// (GL-ISS-1). A search goes through GitHub's issue search.
pub fn list(
    client: &GithubClient,
    project: &str,
    state: IssueState,
    scope: IssueScope,
    search: &str,
    me: &str,
    page: u32,
) -> Result<Paged<Issue>, ProviderError> {
    let path = repo_path(project)?;
    let search = search.trim();
    if !search.is_empty() {
        #[derive(Deserialize)]
        struct Found {
            total_count: u32,
            items: Vec<GhIssue>,
        }
        let mut q = format!("repo:{project} is:issue {search}");
        match state {
            IssueState::Opened => q.push_str(" is:open"),
            IssueState::Closed => q.push_str(" is:closed"),
            IssueState::All => {}
        }
        match scope {
            IssueScope::All => {}
            IssueScope::CreatedByMe => q.push_str(" author:@me"),
            IssueScope::AssignedToMe => q.push_str(" assignee:@me"),
        }
        let page_text = page.max(1).to_string();
        let per_page = PER_PAGE.to_string();
        let found: Found = client.get(
            "/search/issues",
            &[("q", &q), ("sort", "updated"), ("order", "desc"), ("page", &page_text), ("per_page", &per_page)],
        )?;
        let next = (page.max(1) * PER_PAGE < found.total_count).then_some(page.max(1) + 1);
        let items = found.items.into_iter().map(|i| i.into_issue(project)).collect();
        return Ok(Paged { items, next, total: Some(found.total_count) });
    }
    let state = match state {
        IssueState::Opened => "open",
        IssueState::Closed => "closed",
        IssueState::All => "all",
    };
    let mut query = vec![("state", state), ("sort", "updated"), ("direction", "desc")];
    match scope {
        IssueScope::All => {}
        IssueScope::CreatedByMe => query.push(("creator", me)),
        IssueScope::AssignedToMe => query.push(("assignee", me)),
    }
    let found = client.page::<GhIssue>(&format!("{path}/issues"), &query, page, PER_PAGE)?;
    let items = found.items.into_iter().filter(|i| i.pull_request.is_none()).map(|i| i.into_issue(project)).collect();
    Ok(Paged { items, next: found.next, total: None })
}

/// One issue (GL-ISS-5).
pub fn details(client: &GithubClient, project: &str, iid: u64) -> Result<Issue, ProviderError> {
    let issue: GhIssue = client.get(&format!("{}/issues/{iid}", repo_path(project)?), &[])?;
    if issue.pull_request.is_some() {
        return Err(ProviderError::NotFound);
    }
    Ok(issue.into_issue(project))
}

/// Its comments, oldest first (GL-ISS-4).
pub fn notes(client: &GithubClient, project: &str, iid: u64) -> Result<Vec<Note>, ProviderError> {
    #[derive(Deserialize)]
    struct Comment {
        id: u64,
        #[serde(default)]
        body: String,
        user: GhUser,
        #[serde(default)]
        created_at: Option<String>,
    }
    let found: Vec<Comment> = client.all(&format!("{}/issues/{iid}/comments", repo_path(project)?), &[], MAX_NOTES)?;
    Ok(found
        .into_iter()
        .map(|c| Note { id: c.id, body: c.body, author: c.user.into(), created_at: c.created_at, system: false })
        .collect())
}

/// Adds a comment (GL-ISS-4).
pub fn add_note(client: &GithubClient, project: &str, iid: u64, body: &str) -> Result<Note, ProviderError> {
    #[derive(Deserialize)]
    struct Comment {
        id: u64,
        #[serde(default)]
        body: String,
        user: GhUser,
        #[serde(default)]
        created_at: Option<String>,
    }
    let body = check_comment(body)?;
    let path = format!("{}/issues/{iid}/comments", repo_path(project)?);
    let c: Comment = client.send("POST", &path, &serde_json::json!({ "body": body }))?;
    Ok(Note { id: c.id, body: c.body, author: c.user.into(), created_at: c.created_at, system: false })
}

/// The fields GitHub takes; confidentiality and due dates do not exist there.
fn body(fields: &IssueFields, creating: bool) -> Result<serde_json::Map<String, serde_json::Value>, ProviderError> {
    let (title, _) = fields.check(creating)?;
    let mut body = serde_json::Map::new();
    if let Some(title) = title {
        body.insert("title".into(), title.into());
    }
    if let Some(description) = &fields.description {
        body.insert("body".into(), description.clone().into());
    }
    if let Some(assignees) = &fields.assignee_ids {
        body.insert("assignees".into(), serde_json::json!(assignees));
    }
    if let Some(labels) = &fields.labels {
        body.insert("labels".into(), serde_json::json!(labels));
    }
    Ok(body)
}

/// Opens an issue (GL-ISS-2, 3).
pub fn create(client: &GithubClient, project: &str, fields: &IssueFields) -> Result<Issue, ProviderError> {
    let body = body(fields, true)?;
    let issue: GhIssue = client.send("POST", &format!("{}/issues", repo_path(project)?), &body)?;
    Ok(issue.into_issue(project))
}

/// Changes an issue (GL-ISS-2, 3).
pub fn update(client: &GithubClient, project: &str, iid: u64, fields: &IssueFields) -> Result<Issue, ProviderError> {
    let body = body(fields, false)?;
    let issue: GhIssue = client.send("PATCH", &format!("{}/issues/{iid}", repo_path(project)?), &body)?;
    Ok(issue.into_issue(project))
}

/// Closes or reopens an issue (GL-ISS-2).
pub fn set_open(client: &GithubClient, project: &str, iid: u64, open: bool) -> Result<Issue, ProviderError> {
    let body = serde_json::json!({ "state": if open { "open" } else { "closed" } });
    let issue: GhIssue = client.send("PATCH", &format!("{}/issues/{iid}", repo_path(project)?), &body)?;
    Ok(issue.into_issue(project))
}
