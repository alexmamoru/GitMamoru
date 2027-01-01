//! Workspaces and their repositories (GL-PROJ-1..6, PRV-6). Bitbucket has
//! no list of every repository a user can reach; the repositories of each of
//! the user's workspaces are read instead.

use super::client::{BitbucketClient, PER_PAGE, quoted, repo_path};
use super::types::{BbRepo, BbWorkspace};
use crate::providers::error::ProviderError;
use crate::providers::model::{Group, Paged, Project, ProjectDetails, ProjectRef, check_project_key};

/// Most workspaces read for the list of the user's repositories.
const MAX_WORKSPACES: usize = 50;
/// Most recent repositories read from each workspace for that list.
const PER_WORKSPACE: u32 = 100;
/// Workspaces asked at the same time.
const AT_ONCE: usize = 4;

/// The user's workspaces.
fn workspaces(client: &BitbucketClient, limit: usize) -> Result<Vec<BbWorkspace>, ProviderError> {
    #[derive(serde::Deserialize)]
    struct Access {
        workspace: BbWorkspace,
    }
    let found: Vec<Access> = client.all("/user/workspaces", &[], limit)?;
    Ok(found.into_iter().map(|access| access.workspace).collect())
}

/// A search for Bitbucket's `q` parameter: names containing the text.
fn name_filter(search: &str) -> Option<String> {
    let search = search.trim();
    (!search.is_empty()).then(|| format!("name ~ {}", quoted(search)))
}

/// The repositories the user is a member of, most recently changed first,
/// from each workspace, optionally matching `search` (GL-PROJ-1).
pub fn list(client: &BitbucketClient, search: &str, _page: u32) -> Result<Paged<Project>, ProviderError> {
    let filter = name_filter(search);
    let mut query = vec![("role", "member"), ("sort", "-updated_on")];
    if let Some(filter) = &filter {
        query.push(("q", filter));
    }
    let mut all: Vec<Project> = Vec::new();
    for some in workspaces(client, MAX_WORKSPACES)?.chunks(AT_ONCE) {
        let found = std::thread::scope(|scope| {
            let query = &query;
            let asked: Vec<_> = some
                .iter()
                .map(|workspace| {
                    let path = format!("/repositories/{}", workspace.slug);
                    scope.spawn(move || client.page::<BbRepo>(&path, query, 1, PER_WORKSPACE))
                })
                .collect();
            asked
                .into_iter()
                .map(|page| page.join().unwrap_or_else(|panic| std::panic::resume_unwind(panic)))
                .collect::<Result<Vec<_>, _>>()
        })?;
        all.extend(found.into_iter().flat_map(|page| page.items).map(Project::from));
    }
    all.sort_by(|a, b| b.last_activity_at.cmp(&a.last_activity_at));
    Ok(Paged { items: all, next: None, total: None })
}

/// The user's workspaces; Bitbucket has no nested ones.
pub fn groups(client: &BitbucketClient, parent: Option<&str>, _page: u32) -> Result<Paged<Group>, ProviderError> {
    if parent.is_some() {
        return Ok(Paged { items: Vec::new(), next: None, total: Some(0) });
    }
    let items: Vec<Group> = workspaces(client, MAX_WORKSPACES)?.into_iter().map(Group::from).collect();
    Ok(Paged { total: u32::try_from(items.len()).ok(), items, next: None })
}

/// The repositories of a workspace that the user is a member of.
pub fn group_projects(client: &BitbucketClient, group: &str, page: u32) -> Result<Paged<Project>, ProviderError> {
    check_project_key(group)?;
    if group.contains('/') {
        return Err(ProviderError::InvalidInput("invalid workspace"));
    }
    let query = [("role", "member"), ("sort", "-updated_on")];
    let found = client.page::<BbRepo>(&format!("/repositories/{group}"), &query, page, PER_PAGE)?;
    Ok(found.map(Project::from))
}

/// One repository by `workspace/repo` (GL-PROJ-3, 5).
pub fn project(client: &BitbucketClient, id: &str) -> Result<Project, ProviderError> {
    Ok(client.get::<BbRepo>(&repo_path(id)?, &[])?.into())
}

/// A repository with its branches and tags (first page each) (GL-PROJ-3,
/// 6). Bitbucket shows a repository's members to administrators only, so
/// none are listed.
pub fn details(client: &BitbucketClient, id: &str) -> Result<ProjectDetails, ProviderError> {
    #[derive(serde::Deserialize)]
    struct Ref {
        name: String,
    }
    let path = repo_path(id)?;
    let project: Project = client.get::<BbRepo>(&path, &[])?.into();
    let default = project.default_branch.clone().unwrap_or_default();
    let branches = client
        .page::<Ref>(&format!("{path}/refs/branches"), &[("sort", "-target.date")], 1, PER_PAGE)?
        .items
        .into_iter()
        .map(|r| ProjectRef { default: r.name == default, name: r.name, protected: false })
        .collect();
    let tags = client
        .page::<Ref>(&format!("{path}/refs/tags"), &[("sort", "-target.date")], 1, PER_PAGE)?
        .items
        .into_iter()
        .map(|r| ProjectRef { name: r.name, default: false, protected: false })
        .collect();
    Ok(ProjectDetails { project, branches, tags, members: None })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn searches_cannot_break_out_of_the_filter() {
        assert_eq!(name_filter(" shop ").as_deref(), Some("name ~ \"shop\""));
        assert_eq!(name_filter("a\" OR x=\"1").as_deref(), Some("name ~ \"a OR x=1\""));
        assert_eq!(name_filter("  "), None);
    }
}
