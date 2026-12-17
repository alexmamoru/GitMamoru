//! Associating a local repository with a project on a provider (GL-PROJ-5):
//! the remote's address names the server and the project path.

use serde::Serialize;
use ts_rs::TS;

use super::ProviderKind;
use super::model::Project;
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

/// Group, organisation or user of the project a repository comes from, by its
/// `origin` or else its first remote with a server address.
pub fn owner(remotes: &[crate::git::remotes::Remote]) -> Option<String> {
    let of = |remote: &crate::git::remotes::Remote| {
        let (_, path) = remote_location(remote.fetch_url.as_deref()?)?;
        path.rsplit_once('/').map(|(owner, _)| owner.to_owned())
    };
    remotes.iter().find(|r| r.name == "origin").and_then(of).or_else(|| remotes.iter().find_map(of))
}

/// Host of an instance address and the path it is under, for comparison
/// with remote hosts.
fn instance_host(instance: &str) -> Option<(String, String)> {
    let rest = instance.split_once("://")?.1;
    let (host, base) = rest.split_once('/').unwrap_or((rest, ""));
    Some((host.to_ascii_lowercase(), base.trim_matches('/').to_owned()))
}

/// The account whose server serves `url`, and the project path there.
pub fn account_for_remote<'a>(url: &str, accounts: &'a [Account]) -> Option<(&'a Account, String)> {
    let (host, path) = remote_location(url)?;
    accounts.iter().find_map(|account| {
        let (instance, base) = instance_host(&account.instance_url)?;
        let bare = instance.split(':').next().unwrap_or(&instance);
        // GitHub's SSH host for port 443 is `ssh.github.com`.
        let alias = account.provider == ProviderKind::Github && bare == "github.com" && host == "ssh.github.com";
        if !(host == instance || host == bare || alias) {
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

/// A remote of a local repository on a connected server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HostedRemote {
    pub name: String,
    pub provider: ProviderKind,
}

/// A local repository's project, found through one of its remotes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepoLink {
    #[ts(type = "number")]
    pub account_id: i64,
    pub provider: ProviderKind,
    pub remote: String,
    pub project: Project,
}

/// What the providers know of a local repository: which remotes are on a
/// connected server (shown with the provider's mark), and the project of
/// the first one the user can see.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepoHosting {
    pub remotes: Vec<HostedRemote>,
    pub link: Option<RepoLink>,
}

/// The remotes of a repository on connected servers, `origin` first.
pub fn hosted_remotes<'a>(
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::accounts::TokenStorage;

    #[test]
    fn remote_addresses_of_every_kind() {
        let expect = |url: &str, host: &str, path: &str| {
            assert_eq!(remote_location(url), Some((host.to_owned(), path.to_owned())), "{url}");
        };
        expect("https://gitlab.example.com/web/shop_site.git", "gitlab.example.com", "web/shop_site");
        expect("https://user:tok@Gitlab.Example.com/a/b/c", "gitlab.example.com", "a/b/c");
        expect("git@gitlab.example.com:web/shop_site.git", "gitlab.example.com", "web/shop_site");
        expect("ssh://git@gitlab.example.com:2222/group/p.git", "gitlab.example.com", "group/p");
        expect("http://127.0.0.1:8899/g/p.git", "127.0.0.1:8899", "g/p");
        expect("https://bo@bitbucket.org/team/repo.git", "bitbucket.org", "team/repo");
        expect("git@github.com:octo/hello.git", "github.com", "octo/hello");
        assert_eq!(remote_location("/srv/repo.git"), None);
        assert_eq!(remote_location("file:///srv/repo.git"), None);
    }

    #[test]
    fn owner_of_the_origin_first() {
        let remote = |name: &str, url: &str| crate::git::remotes::Remote {
            name: name.into(),
            fetch_url: Some(url.into()),
            push_url: None,
        };
        let mirror = remote("backup", "https://example.org/mirror/p.git");
        assert_eq!(owner(&[mirror.clone(), remote("origin", "git@h:web/shop/p.git")]).as_deref(), Some("web/shop"));
        assert_eq!(owner(&[remote("origin", "/srv/p.git"), mirror]).as_deref(), Some("mirror"));
        assert_eq!(owner(&[]), None);
    }

    #[test]
    fn remotes_find_their_account() {
        let account = |provider: ProviderKind, instance: &str| Account {
            id: 1,
            provider,
            instance_url: instance.into(),
            user_id: "1".into(),
            username: "u".into(),
            display_name: None,
            avatar_url: None,
            login: None,
            storage: TokenStorage::Keyring,
            secret_ref: "x".into(),
        };
        let accounts = [account(ProviderKind::Gitlab, "https://gitlab.example.com")];
        let found = account_for_remote("git@gitlab.example.com:web/x.git", &accounts).unwrap();
        assert_eq!(found.1, "web/x");
        assert!(account_for_remote("https://gitlab.com/a/b.git", &accounts).is_none());
        let sub = [account(ProviderKind::Gitlab, "https://host/gitlab")];
        assert_eq!(account_for_remote("https://host/gitlab/g/p.git", &sub).unwrap().1, "g/p");
        assert_eq!(account_for_remote("git@host:g/p.git", &sub).unwrap().1, "g/p");
        let github = [account(ProviderKind::Github, "https://github.com")];
        assert_eq!(account_for_remote("ssh://git@ssh.github.com:443/octo/x.git", &github).unwrap().1, "octo/x");
        let bitbucket = [account(ProviderKind::Bitbucket, "https://bitbucket.org")];
        assert_eq!(account_for_remote("git@bitbucket.org:team/repo.git", &bitbucket).unwrap().1, "team/repo");
    }
}
