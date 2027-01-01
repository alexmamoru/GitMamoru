//! Fetch, pull and push (BR-4, REMOTE-2, REMOTE-4..8) and remote editing
//! (REMOTE-1). Transport credentials are Git's own (SSH agent, credential
//! helpers); prompts go through askpass when an `AskpassEnv` is given.

use std::ffi::OsStr;
use std::path::Path;

use serde::Deserialize;
use ts_rs::TS;

use super::askpass::AskpassEnv;
use super::init::validate_branch_name;
use super::progress::Progress;
use super::{CancelToken, Git, GitError, RunOptions};

/// Accepts names Git allows for remotes, refusing anything that looks like an option.
pub fn validate_remote_name(git: &Git, name: &str) -> Result<(), GitError> {
    if name.is_empty() || name.starts_with('-') || name.contains('/') && name.ends_with('/') {
        return Err(GitError::InvalidInput("invalid remote name"));
    }
    let check = git.run_with(
        Path::new("/"),
        ["check-ref-format", &format!("refs/remotes/{name}/x")],
        RunOptions::read().ok_codes(&[0, 1]),
    )?;
    if check.code == 0 { Ok(()) } else { Err(GitError::InvalidInput("invalid remote name")) }
}

fn validate_url(url: &str) -> Result<&str, GitError> {
    let url = url.trim();
    if url.is_empty() || url.starts_with('-') || url.chars().any(char::is_control) {
        Err(GitError::InvalidInput("invalid remote URL"))
    } else {
        Ok(url)
    }
}

pub fn add_remote(git: &Git, root: &Path, name: &str, url: &str) -> Result<(), GitError> {
    validate_remote_name(git, name)?;
    let url = validate_url(url)?;
    git.run_with(root, ["remote", "add", "--", name, url], RunOptions::write())?;
    Ok(())
}

/// Changes the fetch URL, or the push URL (`push`; empty removes it).
pub fn set_remote_url(git: &Git, root: &Path, name: &str, url: &str, push: bool) -> Result<(), GitError> {
    validate_remote_name(git, name)?;
    if push && url.trim().is_empty() {
        let key = format!("remote.{name}.pushurl");
        git.run_with(root, ["config", "--unset-all", &key], RunOptions::write().ok_codes(&[0, 5]))?;
        return Ok(());
    }
    let url = validate_url(url)?;
    let mut args = vec!["remote", "set-url"];
    if push {
        args.push("--push");
    }
    args.extend(["--", name, url]);
    git.run_with(root, args, RunOptions::write())?;
    Ok(())
}

pub fn rename_remote(git: &Git, root: &Path, old: &str, new: &str) -> Result<(), GitError> {
    // Git before 2.35 does not take `--` here; the checked names are no options.
    validate_remote_name(git, old)?;
    validate_remote_name(git, new)?;
    git.run_with(root, ["remote", "rename", old, new], RunOptions::write())?;
    Ok(())
}

/// Removes the remote and its remote-tracking branches. Local branches stay.
pub fn remove_remote(git: &Git, root: &Path, name: &str) -> Result<(), GitError> {
    validate_remote_name(git, name)?;
    git.run_with(root, ["remote", "remove", name], RunOptions::write())?;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum PullMode {
    /// Fast-forward when possible, otherwise a merge commit.
    Merge,
    /// Only fast-forward; refuse when the branches diverged.
    FastForwardOnly,
    /// Replay local commits on top of the remote ones.
    Rebase,
}

/// What a running remote command needs from the task it runs in.
pub struct RemoteRun<'a> {
    pub askpass: Option<&'a AskpassEnv>,
    pub cancel: &'a CancelToken,
    pub on_progress: &'a mut dyn FnMut(Progress),
}

pub(crate) fn run_remote(
    git: &Git,
    root: &Path,
    args: impl IntoIterator<Item = impl AsRef<OsStr>>,
    run: RemoteRun<'_>,
) -> Result<(), GitError> {
    let env = run.askpass.map(AskpassEnv::vars).unwrap_or_default();
    let options = RunOptions::write()
        // `ext::` runs arbitrary commands, and `fd::` waits for ever for a
        // connection that only a calling program could pass on.
        .config(&[("protocol.ext.allow", "never"), ("protocol.fd.allow", "never")])
        .env(&env)
        .cancel(run.cancel)
        .progress(run.on_progress);
    git.run_with(root, args, options)?;
    Ok(())
}

/// Fetches one remote, or all of them (`None`), with tags; `prune` removes
/// remote-tracking branches deleted on the remote.
pub fn fetch(git: &Git, root: &Path, remote: Option<&str>, prune: bool, run: RemoteRun<'_>) -> Result<(), GitError> {
    let mut args = vec!["fetch".to_owned(), "--progress".into(), "--tags".into()];
    if prune {
        args.push("--prune".into());
    }
    match remote {
        Some(name) => {
            validate_remote_name(git, name)?;
            args.extend(["--".into(), name.to_owned()]);
        }
        None => args.push("--all".into()),
    }
    run_remote(git, root, args, run)
}

/// Pulls the upstream of the current branch.
pub fn pull(git: &Git, root: &Path, mode: PullMode, run: RemoteRun<'_>) -> Result<(), GitError> {
    let flag = match mode {
        PullMode::Merge => "--no-rebase --no-edit",
        PullMode::FastForwardOnly => "--ff-only",
        PullMode::Rebase => "--rebase",
    };
    let mut args = vec!["pull".to_owned(), "--progress".into()];
    args.extend(flag.split(' ').map(str::to_owned));
    run_remote(git, root, args, run)
}

/// Pulls the upstream of a local branch that is not checked out. Without a
/// working tree only a fast-forward is possible: the fetch refspec has no `+`,
/// so Git refuses a branch that diverged, and also one checked out in
/// another worktree.
pub fn pull_branch(git: &Git, root: &Path, branch: &str, run: RemoteRun<'_>) -> Result<(), GitError> {
    validate_branch_name(git, branch)?;
    let upstream = git.run(
        root,
        [
            "for-each-ref",
            "--format=%(upstream:remotename)%00%(upstream:remoteref)",
            "--count=1",
            &format!("refs/heads/{branch}"),
        ],
    )?;
    let line = upstream.stdout_str()?.trim_end();
    let (remote, remote_ref) = line.split_once('\0').unwrap_or_default();
    if remote.is_empty() || !remote_ref.starts_with("refs/heads/") {
        return Err(GitError::InvalidInput("the branch has no upstream branch on a remote"));
    }
    validate_remote_name(git, remote)?;
    let args = vec![
        "fetch".to_owned(),
        "--progress".into(),
        "--".into(),
        remote.to_owned(),
        format!("{remote_ref}:refs/heads/{branch}"),
    ];
    run_remote(git, root, args, run)
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PushRequest {
    pub remote: String,
    /// Local branch to push.
    pub branch: String,
    /// Branch name on the remote; the same name when `None`.
    pub remote_branch: Option<String>,
    /// Make the pushed branch the upstream of the local one.
    pub set_upstream: bool,
    /// Overwrite the remote branch, but only if it is still where it was last
    /// fetched (`--force-with-lease`). Needs the user's explicit confirmation.
    pub force: bool,
    /// With `force`: the commit of the remote branch the user was shown. The
    /// remote-tracking branch itself may have been moved by a background fetch.
    pub lease: Option<String>,
}

pub fn push(git: &Git, root: &Path, request: &PushRequest, run: RemoteRun<'_>) -> Result<(), GitError> {
    validate_remote_name(git, &request.remote)?;
    validate_branch_name(git, &request.branch)?;
    let target = request.remote_branch.as_deref().unwrap_or(&request.branch);
    validate_branch_name(git, target)?;
    let mut args = vec!["push".to_owned(), "--progress".into()];
    if request.set_upstream {
        args.push("--set-upstream".into());
    }
    if request.force {
        match &request.lease {
            Some(oid) if super::is_object_id(oid) => args.push(format!("--force-with-lease=refs/heads/{target}:{oid}")),
            Some(_) => return Err(GitError::InvalidInput("invalid commit")),
            // Without it, only what the local branch was made from is overwritten.
            None => args.extend(["--force-with-lease".into(), "--force-if-includes".into()]),
        }
    }
    args.extend(["--".into(), request.remote.clone(), format!("refs/heads/{}:refs/heads/{target}", request.branch)]);
    run_remote(git, root, args, run)
}

/// Deletes a branch on the remote.
pub fn delete_remote_branch(
    git: &Git,
    root: &Path,
    remote: &str,
    branch: &str,
    run: RemoteRun<'_>,
) -> Result<(), GitError> {
    validate_remote_name(git, remote)?;
    validate_branch_name(git, branch)?;
    let args =
        vec!["push".to_owned(), "--progress".into(), "--".into(), remote.to_owned(), format!(":refs/heads/{branch}")];
    run_remote(git, root, args, run)
}
