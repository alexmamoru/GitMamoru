//! Releases (GL-REL-1..3, PRV-5).

use serde::Deserialize;

use super::client::{GithubClient, PER_PAGE, repo_path};
use super::types::GhUser;
use crate::providers::error::ProviderError;
use crate::providers::http::encode_path;
use crate::providers::model::{
    NewRelease, Paged, Release, ReleaseAssets, ReleaseLink, ReleaseSource, ReleaseWebLinks, check_tag,
};

#[derive(Debug, Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    author: Option<GhUser>,
    #[serde(default)]
    assets: Vec<Asset>,
    #[serde(default)]
    zipball_url: Option<String>,
    #[serde(default)]
    tarball_url: Option<String>,
    html_url: String,
}

impl From<GhRelease> for Release {
    fn from(release: GhRelease) -> Self {
        let mut sources = Vec::new();
        if let Some(url) = release.zipball_url {
            sources.push(ReleaseSource { format: "zip".into(), url });
        }
        if let Some(url) = release.tarball_url {
            sources.push(ReleaseSource { format: "tar.gz".into(), url });
        }
        Self {
            tag_name: release.tag_name,
            name: release.name.filter(|n| !n.is_empty()),
            description: release.body,
            created_at: release.created_at,
            released_at: release.published_at,
            upcoming_release: release.prerelease || release.draft,
            author: release.author.map(Into::into),
            commit: None,
            assets: ReleaseAssets {
                links: release
                    .assets
                    .into_iter()
                    .map(|a| ReleaseLink {
                        name: a.name,
                        url: a.browser_download_url,
                        link_type: Some("package".into()),
                    })
                    .collect(),
                sources,
            },
            links: ReleaseWebLinks { web: Some(release.html_url) },
        }
    }
}

/// One page of a repository's releases, newest first (GL-REL-1).
pub fn list(client: &GithubClient, project: &str, page: u32) -> Result<Paged<Release>, ProviderError> {
    let found = client.page::<GhRelease>(&format!("{}/releases", repo_path(project)?), &[], page, PER_PAGE)?;
    Ok(Paged { items: found.items.into_iter().map(Into::into).collect(), next: found.next, total: None })
}

/// The release of a tag (GL-REL-1, 3).
pub fn details(client: &GithubClient, project: &str, tag: &str) -> Result<Release, ProviderError> {
    check_tag(tag)?;
    let path = format!("{}/releases/tags/{}", repo_path(project)?, encode_path(tag));
    Ok(client.get::<GhRelease>(&path, &[])?.into())
}

/// Creates a release; GitHub creates its tag from `git_ref` when the tag
/// does not exist (GL-REL-2).
pub fn create(client: &GithubClient, project: &str, release: &NewRelease) -> Result<Release, ProviderError> {
    release.check()?;
    let mut body = serde_json::json!({ "tag_name": release.tag_name });
    if let Some(git_ref) = &release.git_ref {
        body["target_commitish"] = git_ref.clone().into();
    }
    if let Some(name) = &release.name {
        body["name"] = name.clone().into();
    }
    if let Some(description) = &release.description {
        body["body"] = description.clone().into();
    }
    let created: GhRelease = client.send("POST", &format!("{}/releases", repo_path(project)?), &body)?;
    Ok(created.into())
}
