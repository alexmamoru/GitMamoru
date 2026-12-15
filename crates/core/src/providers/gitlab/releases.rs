//! Releases: list, details with assets and tag, create (GL-REL-1..3).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::client::{GitlabClient, GitlabError, encode_path};
use super::merge_requests::MrUser;
use super::projects::Paged;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseCommit {
    pub id: String,
    pub short_id: String,
    #[serde(default)]
    pub title: String,
}

/// A file or link attached to a release.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseLink {
    pub name: String,
    pub url: String,
    /// `other`, `runbook`, `image`, `package`.
    #[serde(default)]
    pub link_type: Option<String>,
}

/// The source archive of the tag in one format.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseSource {
    pub format: String,
    pub url: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseAssets {
    #[serde(default)]
    pub links: Vec<ReleaseLink>,
    #[serde(default)]
    pub sources: Vec<ReleaseSource>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseWebLinks {
    #[serde(default, rename(deserialize = "self"))]
    pub web: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Release {
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub released_at: Option<String>,
    #[serde(default)]
    pub upcoming_release: bool,
    #[serde(default)]
    pub author: Option<MrUser>,
    #[serde(default)]
    pub commit: Option<ReleaseCommit>,
    #[serde(default)]
    pub assets: ReleaseAssets,
    #[serde(default, rename(deserialize = "_links"))]
    pub links: ReleaseWebLinks,
}

/// One page of a project's releases, newest first (GL-REL-1).
pub fn list(client: &GitlabClient, project: u64, page: u32) -> Result<Paged<Release>, GitlabError> {
    Ok(client
        .page(&format!("/projects/{project}/releases"), &[("order_by", "released_at"), ("sort", "desc")], page)?
        .into())
}

/// The release of a tag (GL-REL-1, 3).
pub fn details(client: &GitlabClient, project: u64, tag: &str) -> Result<Release, GitlabError> {
    check_tag(tag)?;
    client.get(&format!("/projects/{project}/releases/{}", encode_path(tag)), &[])
}

/// A new release (GL-REL-2). Its tag is created from `git_ref` when it does
/// not exist yet.
#[derive(Debug, Clone, Default, Deserialize, Serialize, TS)]
#[serde(rename_all(deserialize = "camelCase", serialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct NewRelease {
    pub tag_name: String,
    /// A branch or commit for a tag that does not exist yet.
    #[serde(rename(serialize = "ref"), skip_serializing_if = "Option::is_none")]
    pub git_ref: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

fn check_tag(tag: &str) -> Result<(), GitlabError> {
    if tag.trim().is_empty() || tag.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(GitlabError::InvalidInput("invalid tag name"));
    }
    Ok(())
}

/// Creates a release (GL-REL-2).
pub fn create(client: &GitlabClient, project: u64, release: &NewRelease) -> Result<Release, GitlabError> {
    check_tag(&release.tag_name)?;
    if release.git_ref.as_deref().is_some_and(|r| r.trim().is_empty() || r.chars().any(char::is_whitespace)) {
        return Err(GitlabError::InvalidInput("invalid branch or commit"));
    }
    client.send("POST", &format!("/projects/{project}/releases"), release)
}
