mod common;

use std::path::{Path, PathBuf};

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::CancelToken;
use gitmamoru_core::git::progress::Progress;
use gitmamoru_core::git::sync::{
    PullMode, PushRequest, RemoteRun, add_remote, delete_remote_branch, fetch, pull, pull_branch, push, remove_remote,
    rename_remote, set_remote_url,
};

/// A bare "server" repository with one commit on main and two clones of it.
fn setup(sandbox: &Sandbox) -> (PathBuf, PathBuf, PathBuf) {
    let seed = sandbox.repo("seed");
    let server = sandbox.path("server.git");
    sandbox.sh(sandbox.dir.path(), &["clone", "-q", "--bare", seed.to_str().unwrap(), server.to_str().unwrap()]);
    let url = format!("file://{}", server.display());
    let a = sandbox.path("a");
    let b = sandbox.path("b");
    sandbox.sh(sandbox.dir.path(), &["clone", "-q", &url, a.to_str().unwrap()]);
    sandbox.sh(sandbox.dir.path(), &["clone", "-q", &url, b.to_str().unwrap()]);
    (server, a, b)
}

fn commit(sandbox: &Sandbox, root: &Path, file: &str, content: &str) {
    write(&root.join(file), content);
    sandbox.sh(root, &["add", "."]);
    sandbox.sh(root, &["commit", "-qm", file]);
}

fn rev(sandbox: &Sandbox, root: &Path, what: &str) -> String {
    sandbox.sh(root, &["rev-parse", what]).trim().to_owned()
}

fn with_run<T>(f: impl FnOnce(RemoteRun<'_>) -> T) -> T {
    let cancel = CancelToken::new();
    let mut sink = |_: Progress| {};
    f(RemoteRun { askpass: None, cancel: &cancel, on_progress: &mut sink })
}

fn push_main(force: bool) -> PushRequest {
    PushRequest {
        remote: "origin".into(),
        branch: "main".into(),
        remote_branch: None,
        set_upstream: false,
        force,
        lease: None,
    }
}

#[test]
fn push_fetch_and_pull_modes() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let (server, a, b) = setup(&sandbox);

    commit(&sandbox, &a, "a1.txt", "a1");
    with_run(|run| push(&git, &a, &push_main(false), run)).unwrap();
    assert_eq!(rev(&sandbox, &server, "main"), rev(&sandbox, &a, "HEAD"));

    with_run(|run| fetch(&git, &b, None, true, run)).unwrap();
    assert_eq!(rev(&sandbox, &b, "origin/main"), rev(&sandbox, &a, "HEAD"));
    with_run(|run| pull(&git, &b, PullMode::FastForwardOnly, run)).unwrap();
    assert_eq!(rev(&sandbox, &b, "HEAD"), rev(&sandbox, &a, "HEAD"));

    // Diverged: b pushes first, a's push is rejected, ff-only refuses, rebase works.
    commit(&sandbox, &b, "b1.txt", "b1");
    with_run(|run| push(&git, &b, &push_main(false), run)).unwrap();
    commit(&sandbox, &a, "a2.txt", "a2");
    let err = AppError::from(with_run(|run| push(&git, &a, &push_main(false), run)).unwrap_err());
    assert_eq!(err.code, ErrorCode::Rejected);
    assert!(with_run(|run| pull(&git, &a, PullMode::FastForwardOnly, run)).is_err());
    with_run(|run| pull(&git, &a, PullMode::Rebase, run)).unwrap();
    assert_eq!(rev(&sandbox, &a, "HEAD~1"), rev(&sandbox, &b, "HEAD"), "a2 replayed on top of b1");
    with_run(|run| push(&git, &a, &push_main(false), run)).unwrap();

    // Merge mode creates a merge commit when both sides moved.
    commit(&sandbox, &b, "b2.txt", "b2");
    with_run(|run| pull(&git, &b, PullMode::Merge, run)).unwrap();
    assert_eq!(sandbox.sh(&b, &["rev-list", "--parents", "-n1", "HEAD"]).split_whitespace().count(), 3);
}

#[test]
fn pull_of_a_branch_that_is_not_checked_out() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let (_, a, b) = setup(&sandbox);
    // b works on another branch; its main stays behind origin/main.
    sandbox.sh(&b, &["switch", "-qc", "topic"]);
    commit(&sandbox, &a, "a1.txt", "a1");
    with_run(|run| push(&git, &a, &push_main(false), run)).unwrap();

    with_run(|run| pull_branch(&git, &b, "main", run)).unwrap();
    assert_eq!(rev(&sandbox, &b, "main"), rev(&sandbox, &a, "HEAD"), "main fast-forwarded");
    assert_eq!(rev(&sandbox, &b, "origin/main"), rev(&sandbox, &a, "HEAD"), "tracking branch updated");
    assert_eq!(sandbox.sh(&b, &["branch", "--show-current"]).trim(), "topic", "HEAD untouched");

    // Diverged: refused, main keeps its own commit.
    sandbox.sh(&b, &["switch", "-q", "main"]);
    commit(&sandbox, &b, "b1.txt", "b1");
    sandbox.sh(&b, &["switch", "-q", "topic"]);
    let local = rev(&sandbox, &b, "main");
    commit(&sandbox, &a, "a2.txt", "a2");
    with_run(|run| push(&git, &a, &push_main(false), run)).unwrap();
    assert!(with_run(|run| pull_branch(&git, &b, "main", run)).is_err());
    assert_eq!(rev(&sandbox, &b, "main"), local);

    // No upstream, or not a valid branch name.
    assert!(with_run(|run| pull_branch(&git, &b, "topic", run)).is_err());
    assert!(with_run(|run| pull_branch(&git, &b, "-f", run)).is_err());
}

#[test]
fn force_with_lease_refuses_unseen_remote_work() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let (server, a, b) = setup(&sandbox);

    commit(&sandbox, &b, "b1.txt", "b1");
    with_run(|run| push(&git, &b, &push_main(false), run)).unwrap();
    commit(&sandbox, &a, "a1.txt", "a1");
    // a has not fetched b1: the lease protects it.
    let err = AppError::from(with_run(|run| push(&git, &a, &push_main(true), run)).unwrap_err());
    assert_eq!(err.code, ErrorCode::Rejected);
    // After fetching, a explicitly overwrites it.
    with_run(|run| fetch(&git, &a, Some("origin"), false, run)).unwrap();
    let lease = Some(rev(&sandbox, &a, "origin/main"));
    with_run(|run| push(&git, &a, &PushRequest { lease, ..push_main(true) }, run)).unwrap();
    assert_eq!(rev(&sandbox, &server, "main"), rev(&sandbox, &a, "HEAD"));
}

#[test]
fn new_branch_upstream_and_remote_delete() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let (server, a, _) = setup(&sandbox);
    sandbox.sh(&a, &["switch", "-qc", "topic"]);
    commit(&sandbox, &a, "t.txt", "t");
    let request = PushRequest {
        remote: "origin".into(),
        branch: "topic".into(),
        remote_branch: None,
        set_upstream: true,
        force: false,
        lease: None,
    };
    with_run(|run| push(&git, &a, &request, run)).unwrap();
    assert_eq!(sandbox.sh(&a, &["rev-parse", "--abbrev-ref", "topic@{upstream}"]).trim(), "origin/topic");

    with_run(|run| delete_remote_branch(&git, &a, "origin", "topic", run)).unwrap();
    assert!(sandbox.sh(&server, &["branch", "--list", "topic"]).trim().is_empty());

    let bad = PushRequest { branch: "-f".into(), ..request };
    assert!(with_run(|run| push(&git, &a, &bad, run)).is_err());
}

#[test]
fn remote_editing() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let (server, a, _) = setup(&sandbox);
    let url = format!("file://{}", server.display());

    add_remote(&git, &a, "mirror", &url).unwrap();
    with_run(|run| fetch(&git, &a, Some("mirror"), false, run)).unwrap();
    assert!(!rev(&sandbox, &a, "mirror/main").is_empty());

    set_remote_url(&git, &a, "mirror", "https://example.invalid/x.git", true).unwrap();
    assert_eq!(sandbox.sh(&a, &["config", "remote.mirror.pushurl"]).trim(), "https://example.invalid/x.git");
    set_remote_url(&git, &a, "mirror", "", true).unwrap();
    assert!(sandbox.sh(&a, &["config", "--get-all", "remote.mirror.url"]).contains("server.git"));

    rename_remote(&git, &a, "mirror", "backup").unwrap();
    assert!(sandbox.sh(&a, &["remote"]).contains("backup"));
    remove_remote(&git, &a, "backup").unwrap();
    assert!(!sandbox.sh(&a, &["remote"]).contains("backup"));

    assert!(add_remote(&git, &a, "-x", &url).is_err());
    assert!(add_remote(&git, &a, "ok", "--upload-pack=evil").is_err());
    assert!(add_remote(&git, &a, "bad name", &url).is_err());
}

/// A background fetch moves `origin/main`; what the user was shown counts.
#[test]
fn a_force_push_never_overwrites_commits_the_user_was_not_shown() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let (server, a, b) = setup(&sandbox);
    let shown = rev(&sandbox, &a, "origin/main");
    sandbox.sh(&a, &["commit", "-q", "--amend", "-m", "amended"]);
    commit(&sandbox, &b, "b.txt", "b");
    with_run(|run| push(&git, &b, &push_main(false), run)).unwrap();
    with_run(|run| fetch(&git, &a, None, false, run)).unwrap();

    let theirs = rev(&sandbox, &b, "HEAD");
    for lease in [Some(shown), None] {
        let request = PushRequest { lease, ..push_main(true) };
        assert!(with_run(|run| push(&git, &a, &request, run)).is_err());
        assert_eq!(rev(&sandbox, &server, "main"), theirs);
    }
    let request = PushRequest { lease: Some(theirs), ..push_main(true) };
    with_run(|run| push(&git, &a, &request, run)).unwrap();
    assert_eq!(rev(&sandbox, &server, "main"), rev(&sandbox, &a, "HEAD"));
}

#[test]
fn a_pull_says_why_it_stopped() {
    use gitmamoru_core::error::{AppError, ErrorCode};
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let (_, a, b) = setup(&sandbox);
    commit(&sandbox, &a, "same.txt", "a");
    with_run(|run| push(&git, &a, &push_main(false), run)).unwrap();
    commit(&sandbox, &b, "same.txt", "b");
    let code = |mode| AppError::from(with_run(|run| pull(&git, &b, mode, run)).unwrap_err()).code;
    assert_eq!(code(PullMode::FastForwardOnly), ErrorCode::Diverged);
    assert_eq!(code(PullMode::Merge), ErrorCode::Conflict);
    sandbox.sh(&b, &["merge", "--abort"]);
    assert_eq!(code(PullMode::Rebase), ErrorCode::Conflict);
}
