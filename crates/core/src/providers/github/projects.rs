//! Repositories and organisations (GL-PROJ-1..7, PRV-5).

use super::client::{GithubClient, PER_PAGE, repo_path};
use super::types::{GhCollaborator, GhOrg, GhRepo};
use crate::providers::error::ProviderError;
use crate::providers::model::{Group, Paged, Project, ProjectDetails, ProjectRef, check_project_key};

/// Most repositories read when searching the user's own.
const MAX_SEARCHED: usize = 1000;

fn projects(page: crate::providers::http::Page<GhRepo>) -> Paged<Project> {
    Paged { items: page.items.into_iter().map(Project::from).collect(), next: page.next, total: None }
}

/// The repositories the user owns, collaborates on or reaches through an
/// organisation, most recently changed first. With `search`, those whose
/// name or description match: GitHub's search cannot be limited to the
/// repositories a user can reach, so they are read and filtered here.
pub fn list(client: &GithubClient, search: &str, page: u32) -> Result<Paged<Project>, ProviderError> {
    let query = [("sort", "updated"), ("affiliation", "owner,collaborator,organization_member")];
    let needle = search.trim().to_lowercase();
    if needle.is_empty() {
        return Ok(projects(client.page("/user/repos", &query, page, PER_PAGE)?));
    }
    let found: Vec<GhRepo> = client.all("/user/repos", &query, MAX_SEARCHED)?;
    let items = found
        .into_iter()
        .filter(|repo| {
            repo.full_name.to_lowercase().contains(&needle)
                || repo.description.as_deref().is_some_and(|d| d.to_lowercase().contains(&needle))
        })
        .map(Project::from)
        .collect();
    Ok(Paged { items, next: None, total: None })
}

/// The user's organisations; GitHub has no nested ones.
pub fn groups(client: &GithubClient, parent: Option<&str>, page: u32) -> Result<Paged<Group>, ProviderError> {
    if parent.is_some() {
        return Ok(Paged { items: Vec::new(), next: None, total: Some(0) });
    }
    let found = client.page::<GhOrg>("/user/orgs", &[], page, PER_PAGE)?;
    Ok(Paged { items: found.items.into_iter().map(Group::from).collect(), next: found.next, total: None })
}

/// The repositories of an organisation.
pub fn group_projects(client: &GithubClient, group: &str, page: u32) -> Result<Paged<Project>, ProviderError> {
    check_project_key(group)?;
    if group.contains('/') {
        return Err(ProviderError::InvalidInput("invalid organisation"));
    }
    Ok(projects(client.page(&format!("/orgs/{group}/repos"), &[("sort", "updated")], page, PER_PAGE)?))
}

/// One repository by `owner/repo` (GL-PROJ-3, 5).
pub fn project(client: &GithubClient, id: &str) -> Result<Project, ProviderError> {
    Ok(client.get::<GhRepo>(&repo_path(id)?, &[])?.into())
}

/// A repository with its branches, tags (first page each) and collaborators,
/// when the user may see them (GL-PROJ-3, 6, 7).
pub fn details(client: &GithubClient, id: &str) -> Result<ProjectDetails, ProviderError> {
    #[derive(serde::Deserialize)]
    struct Branch {
        name: String,
        #[serde(default)]
        protected: bool,
    }
    #[derive(serde::Deserialize)]
    struct Tag {
        name: String,
    }
    let path = repo_path(id)?;
    let project: Project = client.get::<GhRepo>(&path, &[])?.into();
    let default = project.default_branch.clone().unwrap_or_default();
    let branches = client
        .page::<Branch>(&format!("{path}/branches"), &[], 1, PER_PAGE)?
        .items
        .into_iter()
        .map(|b| ProjectRef { default: b.name == default, name: b.name, protected: b.protected })
        .collect();
    let tags = client
        .page::<Tag>(&format!("{path}/tags"), &[], 1, PER_PAGE)?
        .items
        .into_iter()
        .map(|t| ProjectRef { name: t.name, default: false, protected: false })
        .collect();
    let members = match client.page::<GhCollaborator>(&format!("{path}/collaborators"), &[], 1, PER_PAGE) {
        Ok(page) => Some(page.items.into_iter().map(Into::into).collect()),
        Err(ProviderError::Forbidden(_) | ProviderError::NotFound) => None,
        Err(error) => return Err(error),
    };
    Ok(ProjectDetails { project, branches, tags, members })
}
