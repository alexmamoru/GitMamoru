//! Projects and groups (GL-PROJ-1..7).

use super::client::{GitlabClient, PER_PAGE, project_path};
use crate::providers::error::ProviderError;
use crate::providers::http::encode_path;
use crate::providers::model::{Group, Member, Paged, Project, ProjectDetails, ProjectRef, check_project_key};

/// The projects the user is a member of, most recently active first,
/// optionally matching `search` (GL-PROJ-1).
pub fn list(client: &GitlabClient, search: &str, page: u32) -> Result<Paged<Project>, ProviderError> {
    let mut query = vec![("membership", "true"), ("order_by", "last_activity_at"), ("archived", "false")];
    let search = search.trim();
    if !search.is_empty() {
        query.push(("search", search));
        query.push(("search_namespaces", "true"));
    }
    Ok(client.page("/projects", &query, page, PER_PAGE)?.into())
}

/// Top-level groups the user can see, or the subgroups of `parent` (GL-PROJ-2).
pub fn groups(client: &GitlabClient, parent: Option<&str>, page: u32) -> Result<Paged<Group>, ProviderError> {
    Ok(match parent {
        Some(id) => {
            check_project_key(id)?;
            let query = [("order_by", "name"), ("all_available", "false")];
            client.page(&format!("/groups/{}/subgroups", encode_path(id)), &query, page, PER_PAGE)?.into()
        }
        None => client.page("/groups", &[("top_level_only", "true"), ("order_by", "name")], page, PER_PAGE)?.into(),
    })
}

/// The projects directly in a group.
pub fn group_projects(client: &GitlabClient, group: &str, page: u32) -> Result<Paged<Project>, ProviderError> {
    check_project_key(group)?;
    let query = [("order_by", "last_activity_at"), ("archived", "false"), ("include_subgroups", "false")];
    Ok(client.page(&format!("/groups/{}/projects", encode_path(group)), &query, page, PER_PAGE)?.into())
}

/// One project by id or path (GL-PROJ-3, 5).
pub fn project(client: &GitlabClient, id: &str) -> Result<Project, ProviderError> {
    client.get(&format!("/projects/{}", project_path(id)?), &[])
}

/// A project with its branches, tags (first page each) and members, when the
/// user may see them (GL-PROJ-3, 6, 7).
pub fn details(client: &GitlabClient, id: &str) -> Result<ProjectDetails, ProviderError> {
    let project = project(client, id)?;
    let path = project_path(id)?;
    let branches = client.page::<ProjectRef>(&format!("/projects/{path}/repository/branches"), &[], 1, PER_PAGE)?.items;
    let tags = client
        .page::<ProjectRef>(&format!("/projects/{path}/repository/tags"), &[("order_by", "updated")], 1, PER_PAGE)?
        .items;
    let members = match client.page::<Member>(&format!("/projects/{path}/members/all"), &[], 1, PER_PAGE) {
        Ok(page) => Some(page.items),
        Err(ProviderError::Forbidden(_)) => None,
        Err(error) => return Err(error),
    };
    Ok(ProjectDetails { project, branches, tags, members })
}
