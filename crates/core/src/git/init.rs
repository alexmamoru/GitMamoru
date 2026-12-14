//! Creating a repository (REPO-3).

use std::path::Path;

use super::{Git, GitError, RunOptions};

/// Rejects names Git would not accept for a branch. Names starting with `-`
/// are refused as well, so they can never be read as an option.
pub fn validate_branch_name(git: &Git, name: &str) -> Result<(), GitError> {
    if name.is_empty() || name.starts_with('-') {
        return Err(GitError::InvalidInput("invalid branch name"));
    }
    let output = git.run_with(
        Path::new("/"),
        ["check-ref-format", &format!("refs/heads/{name}")],
        RunOptions::read().ok_codes(&[0, 1]),
    )?;
    if output.code == 0 { Ok(()) } else { Err(GitError::InvalidInput("invalid branch name")) }
}

/// Creates a repository in `directory`, which is created when missing. Its
/// parent must exist. Existing files in the directory are left as they are.
pub fn init(git: &Git, directory: &Path, initial_branch: Option<&str>) -> Result<(), GitError> {
    if !directory.is_absolute() {
        return Err(GitError::InvalidInput("the path must be absolute"));
    }
    let parent = directory.parent().ok_or(GitError::InvalidInput("cannot create a repository at /"))?;
    if !parent.is_dir() {
        return Err(GitError::PathNotFound(parent.to_path_buf()));
    }
    if directory.exists() && !directory.is_dir() {
        return Err(GitError::NotADirectory(directory.to_path_buf()));
    }
    // `git init` in an existing repository "reinitialises" it; refuse instead.
    if directory.join(".git").exists() {
        return Err(GitError::AlreadyRepository(directory.to_path_buf()));
    }

    let mut args = vec!["init".to_owned()];
    if let Some(branch) = initial_branch.map(str::trim).filter(|b| !b.is_empty()) {
        validate_branch_name(git, branch)?;
        args.push(format!("--initial-branch={branch}"));
    }
    let mut args: Vec<std::ffi::OsString> = args.into_iter().map(Into::into).collect();
    args.push("--".into());
    args.push(directory.as_os_str().to_owned());
    git.run_with(parent, args, RunOptions::write())?;
    Ok(())
}
