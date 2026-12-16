//! Bitbucket's JSON, as far as the application reads it, and how it maps
//! into the shared model.

use serde::Deserialize;

use crate::providers::model::{Group, Namespace, Project, User};

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Href {
    #[serde(default)]
    pub href: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Links {
    #[serde(default)]
    pub html: Href,
    #[serde(default)]
    pub avatar: Href,
    #[serde(default)]
    pub clone: Vec<CloneLink>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CloneLink {
    pub name: String,
    pub href: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BbUser {
    #[serde(default)]
    pub uuid: Option<String>,
    #[serde(default)]
    pub nickname: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub links: Links,
}

impl From<BbUser> for User {
    /// Bitbucket names people by UUID in its API (reviewers, assignees).
    fn from(user: BbUser) -> Self {
        let username = user.nickname.clone().or(user.display_name.clone()).unwrap_or_default();
        Self {
            id: user.uuid.unwrap_or_default(),
            name: user.display_name.unwrap_or_else(|| username.clone()),
            username,
            avatar_url: user.links.avatar.href,
            web_url: user.links.html.href,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct BbWorkspace {
    pub slug: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub links: Links,
}

impl From<BbWorkspace> for Group {
    fn from(workspace: BbWorkspace) -> Self {
        Self {
            id: workspace.slug.clone(),
            name: workspace.name.unwrap_or_else(|| workspace.slug.clone()),
            full_path: workspace.slug,
            description: None,
            avatar_url: workspace.links.avatar.href,
            parent_id: None,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct BranchName {
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BbRepo {
    pub full_name: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub is_private: bool,
    #[serde(default)]
    pub updated_on: Option<String>,
    #[serde(default)]
    pub has_issues: Option<bool>,
    #[serde(default)]
    pub mainbranch: Option<BranchName>,
    #[serde(default)]
    pub workspace: Option<BbWorkspace>,
    #[serde(default)]
    pub links: Links,
}

/// `https://user@bitbucket.org/ws/repo.git` → `https://bitbucket.org/ws/repo.git`.
fn without_user(url: &str) -> String {
    match url.split_once("://") {
        Some((scheme, rest)) => match rest.split_once('@') {
            Some((user, host)) if !user.contains('/') => format!("{scheme}://{host}"),
            _ => url.to_owned(),
        },
        None => url.to_owned(),
    }
}

impl From<BbRepo> for Project {
    fn from(repo: BbRepo) -> Self {
        let workspace = repo.full_name.split('/').next().unwrap_or_default().to_owned();
        let workspace_name = repo.workspace.as_ref().and_then(|w| w.name.clone()).unwrap_or_else(|| workspace.clone());
        let clone = |kind: &str| repo.links.clone.iter().find(|c| c.name == kind).map(|c| c.href.clone());
        Self {
            id: repo.full_name.clone(),
            name: repo.name.clone(),
            name_with_namespace: format!("{workspace_name} / {}", repo.name),
            path_with_namespace: repo.full_name.clone(),
            description: repo.description.clone().filter(|d| !d.is_empty()),
            web_url: repo
                .links
                .html
                .href
                .clone()
                .unwrap_or_else(|| format!("https://bitbucket.org/{}", repo.full_name)),
            ssh_url_to_repo: clone("ssh"),
            http_url_to_repo: clone("https").map(|url| without_user(&url)),
            default_branch: repo.mainbranch.as_ref().map(|b| b.name.clone()),
            visibility: Some(if repo.is_private { "private" } else { "public" }.to_owned()),
            avatar_url: repo.links.avatar.href.clone(),
            star_count: 0,
            last_activity_at: repo.updated_on.clone(),
            archived: false,
            namespace: Namespace {
                id: workspace.clone(),
                name: workspace_name,
                full_path: workspace,
                kind: "group".into(),
            },
            issues_enabled: repo.has_issues,
        }
    }
}

/// Bitbucket's pipeline and step states on GitLab's words.
pub fn ci_status(state: &str, result: Option<&str>, stage: Option<&str>) -> String {
    match state {
        "COMPLETED" => match result.unwrap_or("") {
            "SUCCESSFUL" => "success",
            "STOPPED" => "canceled",
            "EXPIRED" => "skipped",
            _ => "failed",
        },
        "IN_PROGRESS" if matches!(stage, Some("PAUSED" | "HALTED")) => "manual",
        "IN_PROGRESS" | "RUNNING" => "running",
        "PENDING" => "pending",
        "PAUSED" | "HALTED" => "manual",
        _ => "created",
    }
    .to_owned()
}

/// A commit status (`SUCCESSFUL`, `FAILED`, `INPROGRESS`, `STOPPED`) on
/// GitLab's words.
pub fn status_state(state: &str) -> String {
    match state {
        "SUCCESSFUL" => "success",
        "FAILED" => "failed",
        "INPROGRESS" => "running",
        "STOPPED" => "canceled",
        _ => "pending",
    }
    .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repositories_become_projects() {
        let repo: BbRepo = serde_json::from_str(
            r#"{"full_name":"team/shop","name":"shop","is_private":true,"has_issues":false,"mainbranch":{"name":"main"},
                "workspace":{"slug":"team","name":"The Team"},
                "links":{"html":{"href":"https://bitbucket.org/team/shop"},
                         "clone":[{"name":"https","href":"https://ann@bitbucket.org/team/shop.git"},{"name":"ssh","href":"git@bitbucket.org:team/shop.git"}]}}"#,
        )
        .unwrap();
        let project = Project::from(repo);
        assert_eq!(project.id, "team/shop");
        assert_eq!(project.http_url_to_repo.as_deref(), Some("https://bitbucket.org/team/shop.git"));
        assert_eq!(project.name_with_namespace, "The Team / shop");
        assert_eq!(project.issues_enabled, Some(false));
    }

    #[test]
    fn states_on_the_shared_words() {
        assert_eq!(ci_status("COMPLETED", Some("SUCCESSFUL"), None), "success");
        assert_eq!(ci_status("COMPLETED", Some("FAILED"), None), "failed");
        assert_eq!(ci_status("COMPLETED", Some("STOPPED"), None), "canceled");
        assert_eq!(ci_status("IN_PROGRESS", None, Some("PAUSED")), "manual");
        assert_eq!(ci_status("IN_PROGRESS", None, Some("RUNNING")), "running");
        assert_eq!(status_state("INPROGRESS"), "running");
    }
}
