//! Tags (TAG-1..5): create, delete, push, delete on a remote, and details.
//! Checking out a tag is a detached checkout (`branches::checkout_detached`).

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::sync::{RemoteRun, run_remote, validate_remote_name};
use super::{Git, GitError, RunOptions, is_object_id};

/// Checks a tag name with Git's own rules.
pub fn validate_tag_name(git: &Git, name: &str) -> Result<(), GitError> {
    if name.is_empty() || name.starts_with('-') {
        return Err(GitError::InvalidInput("invalid tag name"));
    }
    let output = git.run_with(
        Path::new("/"),
        ["check-ref-format", &format!("refs/tags/{name}")],
        RunOptions::read().ok_codes(&[0, 1]),
    )?;
    if output.code == 0 { Ok(()) } else { Err(GitError::InvalidInput("invalid tag name")) }
}

/// A new tag.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TagRequest {
    pub name: String,
    /// Commit id the tag points to.
    pub target: String,
    /// With a message the tag is annotated (it records the tagger and date);
    /// without one it is lightweight.
    pub message: Option<String>,
}

/// Creates a tag (TAG-1). Git refuses an existing name; nothing is forced.
pub fn create(git: &Git, root: &Path, request: &TagRequest) -> Result<(), GitError> {
    validate_tag_name(git, &request.name)?;
    if !is_object_id(&request.target) {
        return Err(GitError::InvalidInput("invalid commit id"));
    }
    let message = request.message.as_deref().map(str::trim).filter(|m| !m.is_empty());
    match message {
        // The message goes on stdin, so any text works and nothing opens an editor.
        Some(message) => {
            git.run_with(
                root,
                ["tag", "--annotate", "--file=-", "--end-of-options", &request.name, &request.target],
                RunOptions::write().input(message.as_bytes()),
            )?;
        }
        None => {
            git.run_with(root, ["tag", "--end-of-options", &request.name, &request.target], RunOptions::write())?;
        }
    }
    Ok(())
}

/// Deletes a local tag (TAG-2). The UI asks first.
pub fn delete(git: &Git, root: &Path, name: &str) -> Result<(), GitError> {
    validate_tag_name(git, name)?;
    git.run_with(root, ["tag", "--delete", "--", name], RunOptions::write())?;
    Ok(())
}

/// Pushes one tag to a remote (TAG-3).
pub fn push(git: &Git, root: &Path, remote: &str, name: &str, run: RemoteRun<'_>) -> Result<(), GitError> {
    validate_remote_name(git, remote)?;
    validate_tag_name(git, name)?;
    let refspec = format!("refs/tags/{name}:refs/tags/{name}");
    run_remote(git, root, vec!["push".into(), "--progress".into(), "--".into(), remote.to_owned(), refspec], run)
}

/// Deletes a tag on a remote. The UI asks first.
pub fn delete_remote(git: &Git, root: &Path, remote: &str, name: &str, run: RemoteRun<'_>) -> Result<(), GitError> {
    validate_remote_name(git, remote)?;
    validate_tag_name(git, name)?;
    let refspec = format!(":refs/tags/{name}");
    run_remote(git, root, vec!["push".into(), "--progress".into(), "--".into(), remote.to_owned(), refspec], run)
}

/// What is known about a tag (TAG-4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TagDetails {
    pub name: String,
    /// The commit the tag points to.
    pub target: String,
    pub annotated: bool,
    pub tagger_name: Option<String>,
    pub tagger_email: Option<String>,
    #[ts(type = "number | null")]
    pub tagger_time: Option<i64>,
    /// Message of an annotated tag.
    pub message: Option<String>,
}

pub fn details(git: &Git, root: &Path, name: &str) -> Result<TagDetails, GitError> {
    validate_tag_name(git, name)?;
    let format = "%(objecttype)%00%(*objectname)%00%(objectname)%00%(taggername)%00%(taggeremail:trim)%00%(taggerdate:unix)%00%(contents)";
    let output = git.run_with(
        root,
        ["for-each-ref", &format!("--format={format}"), "--count=1", &format!("refs/tags/{name}")],
        RunOptions::read(),
    )?;
    let text = output.stdout_lossy();
    let mut parts = text.splitn(7, '\0');
    let mut next = || parts.next().unwrap_or_default().to_owned();
    let kind = next();
    if kind.is_empty() {
        return Err(GitError::InvalidInput("the tag does not exist"));
    }
    let peeled = next();
    let object = next();
    let annotated = kind == "tag";
    let some = |value: String| if value.is_empty() { None } else { Some(value) };
    let tagger_name = some(next());
    let tagger_email = some(next());
    let tagger_time = next().trim().parse().ok();
    let message = some(next().trim_end().to_owned());
    Ok(TagDetails {
        name: name.to_owned(),
        target: if annotated { peeled } else { object },
        annotated,
        tagger_name: tagger_name.filter(|_| annotated),
        tagger_email: tagger_email.filter(|_| annotated),
        tagger_time: tagger_time.filter(|_| annotated),
        message: message.filter(|_| annotated),
    })
}
