//! Releases (GL-REL-1..3).

use super::client::{GitlabClient, PER_PAGE, project_path};
use crate::providers::error::ProviderError;
use crate::providers::http::encode_path;
use crate::providers::model::{NewRelease, Paged, Release, check_tag};

/// One page of a project's releases, newest first (GL-REL-1).
pub fn list(client: &GitlabClient, project: &str, page: u32) -> Result<Paged<Release>, ProviderError> {
    let path = format!("/projects/{}/releases", project_path(project)?);
    Ok(client.page(&path, &[("order_by", "released_at"), ("sort", "desc")], page, PER_PAGE)?.into())
}

/// The release of a tag (GL-REL-1, 3).
pub fn details(client: &GitlabClient, project: &str, tag: &str) -> Result<Release, ProviderError> {
    check_tag(tag)?;
    client.get(&format!("/projects/{}/releases/{}", project_path(project)?, encode_path(tag)), &[])
}

/// Creates a release; GitLab creates its tag from `git_ref` when the tag
/// does not exist (GL-REL-2).
pub fn create(client: &GitlabClient, project: &str, release: &NewRelease) -> Result<Release, ProviderError> {
    release.check()?;
    let mut body = serde_json::json!({ "tag_name": release.tag_name });
    for (key, value) in [("ref", &release.git_ref), ("name", &release.name), ("description", &release.description)] {
        if let Some(value) = value {
            body[key] = serde_json::Value::String(value.clone());
        }
    }
    client.send("POST", &format!("/projects/{}/releases", project_path(project)?), &body)
}
