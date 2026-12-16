//! GitHub's JSON, as far as the application reads it, and how it maps into
//! the shared model.

use serde::Deserialize;

use crate::providers::model::{Group, Member, Namespace, Project, ProjectLabel, User};

#[derive(Debug, Clone, Deserialize)]
pub struct GhUser {
    pub login: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub html_url: Option<String>,
    /// `User` or `Organization`.
    #[serde(default, rename = "type")]
    pub kind: Option<String>,
}

impl From<GhUser> for User {
    /// GitHub's API names people by login (assignees, reviewers), so the
    /// login is the id.
    fn from(user: GhUser) -> Self {
        Self {
            id: user.login.clone(),
            name: user.name.filter(|name| !name.is_empty()).unwrap_or_else(|| user.login.clone()),
            username: user.login,
            avatar_url: user.avatar_url,
            web_url: user.html_url,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GhPermissions {
    #[serde(default)]
    pub admin: bool,
    #[serde(default)]
    pub maintain: bool,
    #[serde(default)]
    pub push: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GhRepo {
    pub name: String,
    pub full_name: String,
    pub owner: GhUser,
    #[serde(default)]
    pub description: Option<String>,
    pub html_url: String,
    #[serde(default)]
    pub ssh_url: Option<String>,
    #[serde(default)]
    pub clone_url: Option<String>,
    #[serde(default)]
    pub default_branch: Option<String>,
    #[serde(default)]
    pub visibility: Option<String>,
    #[serde(default)]
    pub private: bool,
    #[serde(default)]
    pub stargazers_count: u32,
    #[serde(default)]
    pub pushed_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub has_issues: Option<bool>,
    #[serde(default)]
    pub permissions: Option<GhPermissions>,
}

impl From<GhRepo> for Project {
    fn from(repo: GhRepo) -> Self {
        let owner = repo.owner.login.clone();
        let kind = if repo.owner.kind.as_deref() == Some("Organization") { "group" } else { "user" };
        Self {
            id: repo.full_name.clone(),
            name: repo.name,
            name_with_namespace: repo.full_name.replace('/', " / "),
            path_with_namespace: repo.full_name,
            description: repo.description,
            web_url: repo.html_url,
            ssh_url_to_repo: repo.ssh_url,
            http_url_to_repo: repo.clone_url,
            default_branch: repo.default_branch,
            visibility: repo.visibility.or(Some(if repo.private { "private" } else { "public" }.to_owned())),
            avatar_url: repo.owner.avatar_url,
            star_count: repo.stargazers_count,
            last_activity_at: repo.pushed_at.or(repo.updated_at),
            archived: repo.archived,
            namespace: Namespace { id: owner.clone(), name: owner.clone(), full_path: owner, kind: kind.to_owned() },
            issues_enabled: repo.has_issues,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GhOrg {
    pub login: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
}

impl From<GhOrg> for Group {
    fn from(org: GhOrg) -> Self {
        Self {
            id: org.login.clone(),
            name: org.login.clone(),
            full_path: org.login,
            description: org.description,
            avatar_url: org.avatar_url,
            parent_id: None,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GhCollaborator {
    pub login: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub role_name: Option<String>,
}

impl From<GhCollaborator> for Member {
    /// GitHub's roles on GitLab's levels.
    fn from(person: GhCollaborator) -> Self {
        let access_level = match person.role_name.as_deref() {
            Some("admin") => 50,
            Some("maintain") => 40,
            Some("write") => 30,
            _ => 20,
        };
        Self {
            id: person.login.clone(),
            name: person.login.clone(),
            username: person.login,
            avatar_url: person.avatar_url,
            access_level,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GhLabel {
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

impl From<GhLabel> for ProjectLabel {
    fn from(label: GhLabel) -> Self {
        Self {
            name: label.name,
            color: label.color.filter(|c| !c.is_empty()).map(|c| format!("#{c}")),
            text_color: None,
            description: label.description,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GhMilestone {
    pub title: String,
}

/// `open` → `opened`, as the shared model says.
pub fn open_state(state: &str) -> String {
    if state == "open" { "opened".to_owned() } else { state.to_owned() }
}

/// GitHub's workflow run and job states on GitLab's words.
pub fn ci_status(status: &str, conclusion: Option<&str>) -> String {
    match status {
        "completed" => match conclusion.unwrap_or("") {
            "success" => "success",
            "failure" | "timed_out" | "startup_failure" => "failed",
            "cancelled" | "stale" => "canceled",
            "skipped" | "neutral" => "skipped",
            "action_required" => "manual",
            _ => "failed",
        },
        "in_progress" => "running",
        "waiting" => "manual",
        "queued" | "requested" | "pending" => "pending",
        _ => "created",
    }
    .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repositories_become_projects() {
        let repo: GhRepo = serde_json::from_str(
            r#"{"name":"hello","full_name":"octo/hello","owner":{"login":"octo","type":"Organization","avatar_url":"https://a/o.png"},
                "html_url":"https://github.com/octo/hello","clone_url":"https://github.com/octo/hello.git","ssh_url":"git@github.com:octo/hello.git",
                "default_branch":"main","private":true,"stargazers_count":3,"pushed_at":"2026-12-01T00:00:00Z","has_issues":false}"#,
        )
        .unwrap();
        let project = Project::from(repo);
        assert_eq!((project.id.as_str(), project.path_with_namespace.as_str()), ("octo/hello", "octo/hello"));
        assert_eq!(project.namespace.kind, "group");
        assert_eq!(project.visibility.as_deref(), Some("private"));
        assert_eq!(project.issues_enabled, Some(false));
    }

    #[test]
    fn states_on_the_shared_words() {
        assert_eq!(open_state("open"), "opened");
        assert_eq!(ci_status("completed", Some("failure")), "failed");
        assert_eq!(ci_status("completed", Some("cancelled")), "canceled");
        assert_eq!(ci_status("in_progress", None), "running");
        assert_eq!(ci_status("queued", None), "pending");
        assert_eq!(ci_status("waiting", None), "manual");
    }

    #[test]
    fn people_are_named_by_login() {
        let user =
            User::from(GhUser { login: "octo".into(), name: None, avatar_url: None, html_url: None, kind: None });
        assert_eq!((user.id.as_str(), user.name.as_str()), ("octo", "octo"));
    }
}
