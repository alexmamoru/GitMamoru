//! Associating a local repository with a GitLab project (GL-PROJ-5): the
//! remote's address names the instance and the project path.

use serde::Serialize;
use ts_rs::TS;

use super::client::{GitlabClient, GitlabError, encode_path};
use super::projects::Project;
use crate::store::accounts::Account;

/// Host (lower case, with a port if given) and project path of a remote URL:
/// `https://host/group/p.git`, `git@host:group/p.git`, `ssh://git@host:22/group/p`.
pub fn remote_location(url: &str) -> Option<(String, String)> {
    let url = url.trim();
    let (host, path) = if let Some((scheme, rest)) = url.split_once("://") {
        if !["https", "http", "ssh", "git+ssh"].contains(&scheme.to_ascii_lowercase().as_str()) {
            return None;
        }
        let rest = rest.rsplit_once('@').map_or(rest, |(_, r)| r);
        let (host, path) = rest.split_once('/')?;
        // SSH URLs carry an SSH port, not the web one.
        let host = if scheme.to_ascii_lowercase().contains("ssh") { host.split(':').next()? } else { host };
        (host.to_owned(), path.to_owned())
    } else {
        // scp-like: user@host:path
        let (left, path) = url.split_once(':')?;
        if path.starts_with("//") {
            return None;
        }
        let host = left.rsplit_once('@').map_or(left, |(_, h)| h);
        (host.to_owned(), path.to_owned())
    };
    let path = path.trim_matches('/').trim_end_matches(".git").to_owned();
    (!host.is_empty() && !path.is_empty() && !path.contains("..")).then(|| (host.to_ascii_lowercase(), path))
}

/// Host of an instance address, for comparison with remote hosts.
fn instance_host(instance: &str) -> Option<(String, String)> {
    let rest = instance.split_once("://")?.1;
    let (host, base) = rest.split_once('/').unwrap_or((rest, ""));
    Some((host.to_ascii_lowercase(), base.trim_matches('/').to_owned()))
}

/// The account whose instance serves `url`, and the project path there.
pub fn account_for_remote<'a>(url: &str, accounts: &'a [Account]) -> Option<(&'a Account, String)> {
    let (host, path) = remote_location(url)?;
    accounts.iter().find_map(|account| {
        let (instance, base) = instance_host(&account.instance_url)?;
        let bare = instance.split(':').next().unwrap_or(&instance);
        let same_host = host == instance || host == bare;
        if account.provider != "gitlab" || !same_host {
            return None;
        }
        // An instance under a path ("/gitlab") prefixes HTTPS paths only.
        let path = if base.is_empty() {
            path.clone()
        } else {
            path.strip_prefix(&format!("{base}/")).unwrap_or(&path).to_owned()
        };
        Some((account, path))
    })
}

/// A local repository's GitLab project, found through one of its remotes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepoLink {
    #[ts(type = "number")]
    pub account_id: i64,
    pub remote: String,
    pub project: Project,
}

/// What GitLab knows of a local repository: which remotes are on a connected
/// instance (shown with the GitLab mark), and the project of the first one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepoGitlab {
    pub remotes: Vec<String>,
    pub link: Option<RepoLink>,
}

/// The remotes of a repository on connected instances, `origin` first.
pub fn gitlab_remotes<'a>(
    remotes: &[crate::git::remotes::Remote],
    accounts: &'a [Account],
) -> Vec<(String, &'a Account, String)> {
    let mut found: Vec<(String, &Account, String)> = remotes
        .iter()
        .filter_map(|remote| {
            let url = remote.fetch_url.as_deref()?;
            let (account, path) = account_for_remote(url, accounts)?;
            Some((remote.name.clone(), account, path))
        })
        .collect();
    found.sort_by_key(|(name, _, _)| name != "origin");
    found
}

/// Looks the project up on GitLab (GL-PROJ-5); `None` when the user cannot
/// see it there.
pub fn find_project(client: &GitlabClient, path: &str) -> Result<Option<Project>, GitlabError> {
    match client.get(&format!("/projects/{}", encode_path(path)), &[]) {
        Ok(project) => Ok(Some(project)),
        Err(GitlabError::NotFound | GitlabError::Forbidden(_)) => Ok(None),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::accounts::TokenStorage;

    #[test]
    fn remote_addresses_of_every_kind() {
        let expect = |url: &str, host: &str, path: &str| {
            assert_eq!(remote_location(url), Some((host.to_owned(), path.to_owned())), "{url}");
        };
        expect(
            "https://gitlab.example.com/web/shop_site.git",
            "gitlab.example.com",
            "web/shop_site",
        );
        expect("https://user:tok@Gitlab.Example.com/a/b/c", "gitlab.example.com", "a/b/c");
        expect("git@gitlab.example.com:web/shop_site.git", "gitlab.example.com", "web/shop_site");
        expect("ssh://git@gitlab.example.com:2222/group/p.git", "gitlab.example.com", "group/p");
        expect("http://127.0.0.1:8899/g/p.git", "127.0.0.1:8899", "g/p");
        assert_eq!(remote_location("/srv/repo.git"), None);
        assert_eq!(remote_location("file:///srv/repo.git"), None);
    }

    #[test]
    fn remotes_find_their_account() {
        let account = |instance: &str| Account {
            id: 1,
            provider: "gitlab".into(),
            instance_url: instance.into(),
            user_id: "1".into(),
            username: "u".into(),
            display_name: None,
            avatar_url: None,
            storage: TokenStorage::Keyring,
            secret_ref: "x".into(),
        };
        let accounts = [account("https://gitlab.example.com")];
        let found = account_for_remote("git@gitlab.example.com:web/x.git", &accounts).unwrap();
        assert_eq!(found.1, "web/x");
        assert!(account_for_remote("https://gitlab.com/a/b.git", &accounts).is_none());
        let sub = [account("https://host/gitlab")];
        assert_eq!(account_for_remote("https://host/gitlab/g/p.git", &sub).unwrap().1, "g/p");
        assert_eq!(account_for_remote("git@host:g/p.git", &sub).unwrap().1, "g/p");
    }
}
