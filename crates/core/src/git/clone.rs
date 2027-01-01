//! Cloning a repository (REPO-2) with progress and cancellation.

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use super::init::validate_branch_name;
use super::progress::Progress;
use super::sync::{RemoteRun, run_remote};
use super::{CancelToken, Git, GitError};

#[derive(Debug, Clone)]
pub struct CloneRequest {
    pub url: String,
    /// Absolute path of the new working tree.
    pub directory: PathBuf,
    pub branch: Option<String>,
}

/// Checks the request before any work starts, so mistakes are reported at once.
pub fn validate(git: &Git, request: &CloneRequest) -> Result<(), GitError> {
    let url = request.url.trim();
    if url.is_empty() || url.starts_with('-') || url.chars().any(char::is_control) {
        return Err(GitError::InvalidInput("invalid repository URL"));
    }
    let directory = &request.directory;
    if !directory.is_absolute() {
        return Err(GitError::InvalidInput("the path must be absolute"));
    }
    let parent = directory.parent().ok_or(GitError::InvalidInput("cannot clone into /"))?;
    if !parent.is_dir() {
        return Err(GitError::PathNotFound(parent.to_path_buf()));
    }
    if directory.exists() && !is_empty_dir(directory) {
        return Err(GitError::DestinationNotEmpty(directory.clone()));
    }
    if let Some(branch) = request.branch.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
        validate_branch_name(git, branch)?;
    }
    Ok(())
}

pub(super) fn is_empty_dir(path: &Path) -> bool {
    fs::read_dir(path).is_ok_and(|mut entries| entries.next().is_none())
}

/// Clones `request.url`. On cancellation Git is asked to stop and removes
/// what it created, as it does for Ctrl+C in a terminal.
pub fn clone(
    git: &Git,
    request: &CloneRequest,
    cancel: &CancelToken,
    on_progress: &mut dyn FnMut(Progress),
    askpass: Option<&super::askpass::AskpassEnv>,
) -> Result<(), GitError> {
    validate(git, request)?;
    let parent = request.directory.parent().ok_or(GitError::InvalidInput("cannot clone into /"))?;

    let mut args: Vec<OsString> = vec!["clone".into(), "--progress".into()];
    if let Some(branch) = request.branch.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
        args.push("--branch".into());
        args.push(branch.into());
    }
    args.push("--".into());
    args.push(request.url.trim().into());
    args.push(request.directory.as_os_str().to_owned());

    run_remote(git, parent, args, RemoteRun { askpass, cancel, on_progress })
}
