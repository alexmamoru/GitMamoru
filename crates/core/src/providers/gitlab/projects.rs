//! Projects and groups (GL-PROJ-1..4, 6, 7).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::client::{GitlabClient, GitlabError, Page};

/// One page of a list for the frontend (GL-API-2).
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Paged<T: TS> {
    pub items: Vec<T>,
    pub next: Option<u32>,
    pub total: Option<u32>,
}

impl<T: TS> From<Page<T>> for Paged<T> {
    fn from(page: Page<T>) -> Self {
        Self { items: page.items, next: page.next, total: page.total }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Namespace {
    #[ts(type = "number")]
    pub id: u64,
    pub name: String,
    pub full_path: String,
    /// `user` or `group`.
    pub kind: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Project {
    #[ts(type = "number")]
    pub id: u64,
    pub name: String,
    pub name_with_namespace: String,
    pub path_with_namespace: String,
    #[serde(default)]
    pub description: Option<String>,
    pub web_url: String,
    #[serde(default)]
    pub ssh_url_to_repo: Option<String>,
    #[serde(default)]
    pub http_url_to_repo: Option<String>,
    #[serde(default)]
    pub default_branch: Option<String>,
    /// `private`, `internal` or `public`.
    #[serde(default)]
    pub visibility: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub star_count: u32,
    #[serde(default)]
    pub last_activity_at: Option<String>,
    #[serde(default)]
    pub archived: bool,
    pub namespace: Namespace,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Group {
    #[ts(type = "number")]
    pub id: u64,
    pub name: String,
    pub full_path: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    #[ts(type = "number | null")]
    pub parent_id: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ProjectRef {
    pub name: String,
    #[serde(default)]
    pub default: bool,
    #[serde(default)]
    pub protected: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Member {
    #[ts(type = "number")]
    pub id: u64,
    pub username: String,
    pub name: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
    /// 10 guest, 20 reporter, 30 developer, 40 maintainer, 50 owner.
    #[serde(default)]
    pub access_level: u32,
}

/// The projects the user is a member of, most recently active first,
/// optionally matching `search` (GL-PROJ-1).
pub fn list(client: &GitlabClient, search: &str, page: u32) -> Result<Paged<Project>, GitlabError> {
    let mut query = vec![("membership", "true"), ("order_by", "last_activity_at"), ("archived", "false")];
    let search = search.trim();
    if !search.is_empty() {
        query.push(("search", search));
        query.push(("search_namespaces", "true"));
    }
    Ok(client.page("/projects", &query, page)?.into())
}

/// Top-level groups the user can see, or the subgroups of `parent` (GL-PROJ-2).
pub fn groups(client: &GitlabClient, parent: Option<u64>, page: u32) -> Result<Paged<Group>, GitlabError> {
    let query = [("order_by", "name"), ("all_available", "false")];
    Ok(match parent {
        Some(id) => client.page(&format!("/groups/{id}/subgroups"), &query, page)?.into(),
        None => client.page("/groups", &[("top_level_only", "true"), ("order_by", "name")], page)?.into(),
    })
}

/// The projects directly in a group.
pub fn group_projects(client: &GitlabClient, group: u64, page: u32) -> Result<Paged<Project>, GitlabError> {
    let query = [("order_by", "last_activity_at"), ("archived", "false"), ("include_subgroups", "false")];
    Ok(client.page(&format!("/groups/{group}/projects"), &query, page)?.into())
}

/// One project (GL-PROJ-3).
pub fn project(client: &GitlabClient, id: u64) -> Result<Project, GitlabError> {
    client.get(&format!("/projects/{id}"), &[])
}

/// Branches and tags of a project, first page each (GL-PROJ-6).
pub fn refs(client: &GitlabClient, id: u64) -> Result<(Vec<ProjectRef>, Vec<ProjectRef>), GitlabError> {
    let branches = client.page::<ProjectRef>(&format!("/projects/{id}/repository/branches"), &[], 1)?.items;
    let tags =
        client.page::<ProjectRef>(&format!("/projects/{id}/repository/tags"), &[("order_by", "updated")], 1)?.items;
    Ok((branches, tags))
}

/// Members of a project, inherited ones included, when the user may see them
/// (GL-PROJ-7); `None` when GitLab does not allow it.
pub fn members(client: &GitlabClient, id: u64) -> Result<Option<Vec<Member>>, GitlabError> {
    match client.page::<Member>(&format!("/projects/{id}/members/all"), &[], 1) {
        Ok(page) => Ok(Some(page.items)),
        Err(GitlabError::Forbidden(_)) => Ok(None),
        Err(error) => Err(error),
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ProjectDetails {
    pub project: Project,
    pub branches: Vec<ProjectRef>,
    pub tags: Vec<ProjectRef>,
    /// `None` when GitLab does not show members to this user.
    pub members: Option<Vec<Member>>,
}

/// A project with its branches, tags and members (GL-PROJ-3, 6, 7).
pub fn details(client: &GitlabClient, id: u64) -> Result<ProjectDetails, GitlabError> {
    let project = project(client, id)?;
    let (branches, tags) = refs(client, id)?;
    let members = members(client, id)?;
    Ok(ProjectDetails { project, branches, tags, members })
}
