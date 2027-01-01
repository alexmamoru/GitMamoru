mod common;

use std::fs;
use std::sync::mpsc;
use std::time::Duration;

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::clone::{CloneRequest, clone};
use gitmamoru_core::git::repository::inspect;
use gitmamoru_core::git::status::Head;
use gitmamoru_core::git::{CancelToken, repository, watch};

fn request(url: String, directory: std::path::PathBuf, branch: Option<&str>) -> CloneRequest {
    CloneRequest { url, directory, branch: branch.map(str::to_owned) }
}

#[test]
fn clones_with_progress_and_branch() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let origin = sandbox.repo("origin");
    sandbox.sh(&origin, &["branch", "feature"]);
    for i in 0..30 {
        write(&origin.join(format!("f{i}.txt")), &"x".repeat(1000 + i));
    }
    sandbox.sh(&origin, &["add", "."]);
    sandbox.sh(&origin, &["commit", "-q", "-m", "files"]);

    let dest = sandbox.path("copy");
    let mut phases = Vec::new();
    let url = format!("file://{}", origin.display());
    clone(
        &git,
        &request(url, dest.clone(), Some("feature")),
        &CancelToken::new(),
        &mut |p| {
            phases.push(p.phase);
        },
        None,
    )
    .unwrap();
    assert!(!phases.is_empty(), "no progress reported");
    let snap = repository::snapshot(&git, &dest, 10).unwrap();
    assert!(matches!(snap.head, Head::Branch { ref name, .. } if name == "feature"));
}

#[test]
fn refuses_bad_requests_before_running() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let origin = sandbox.repo("origin");
    let url = format!("file://{}", origin.display());
    let code =
        |req: CloneRequest| AppError::from(clone(&git, &req, &CancelToken::new(), &mut |_| {}, None).unwrap_err()).code;

    let occupied = sandbox.path("occupied");
    write(&occupied.join("file"), "x");
    assert_eq!(code(request(url.clone(), occupied.clone(), None)), ErrorCode::AlreadyExists);
    assert_eq!(fs::read_to_string(occupied.join("file")).unwrap(), "x");
    assert_eq!(code(request("--upload-pack=touch /tmp/x".into(), sandbox.path("a"), None)), ErrorCode::InvalidInput);
    assert_eq!(code(request(String::new(), sandbox.path("a"), None)), ErrorCode::InvalidInput);
    assert_eq!(code(request(url.clone(), sandbox.path("no/parent/x"), None)), ErrorCode::NotFound);
    assert_eq!(code(request(url, sandbox.path("a"), Some("bad..branch"))), ErrorCode::InvalidInput);
    assert_eq!(code(request("ext::sh -c touch% /tmp/pwned".into(), sandbox.path("b"), None)), ErrorCode::GitFailed);
    assert_eq!(code(request("fd::17".into(), sandbox.path("b"), None)), ErrorCode::GitFailed);
    assert!(!sandbox.path("a").exists());
}

#[test]
fn a_missing_remote_is_reported() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let url = format!("file://{}", sandbox.path("nothing").display());
    let err = clone(&git, &request(url, sandbox.path("c"), None), &CancelToken::new(), &mut |_| {}, None).unwrap_err();
    let err = AppError::from(err);
    assert!(matches!(err.code, ErrorCode::GitFailed | ErrorCode::Network), "{err:?}");
    assert!(err.detail.unwrap().starts_with("git clone:"));
}

#[test]
fn watcher_reports_changes_but_not_ignored_directories() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join(".gitignore"), "ignored/\nvendor/\n");
    fs::create_dir_all(root.join("ignored/deep")).unwrap();
    fs::create_dir_all(root.join("src")).unwrap();
    let info = inspect(&git, &root).unwrap();

    let (tx, rx) = mpsc::channel();
    let watch = watch::watch(
        Some(std::path::Path::new(&info.root)),
        std::path::Path::new(&info.git_dir),
        std::path::Path::new(&info.common_dir),
        move || tx.send(()).unwrap(),
    )
    .unwrap();
    assert!(!watch.partial);
    let quiet = Duration::from_millis(800);
    let wait = Duration::from_secs(4);

    write(&root.join("ignored/deep/x.log"), "x");
    assert!(rx.recv_timeout(quiet).is_err(), "change in an ignored directory was reported");

    write(&root.join("src/main.rs"), "fn main() {}");
    rx.recv_timeout(wait).expect("change in the working tree");

    fs::create_dir(root.join("later")).unwrap();
    rx.recv_timeout(wait).expect("directory creation");
    std::thread::sleep(Duration::from_millis(400));
    while rx.try_recv().is_ok() {}
    write(&root.join("later/new.txt"), "n");
    rx.recv_timeout(wait).expect("change in a directory created after the start");

    // An ignored directory created later (an install of packages) stays out.
    fs::create_dir(root.join("vendor")).unwrap();
    // Its own creation may or may not be reported.
    std::thread::sleep(quiet);
    while rx.try_recv().is_ok() {}
    fs::create_dir(root.join("vendor/package")).unwrap();
    write(&root.join("vendor/package/a.js"), "a");
    std::thread::sleep(Duration::from_millis(500));
    write(&root.join("vendor/package/b.js"), "b");
    assert!(rx.recv_timeout(quiet).is_err(), "change in an ignored directory created later was reported");

    sandbox.sh(&root, &["branch", "topic"]);
    rx.recv_timeout(wait).expect("new branch");

    drop(watch);
    std::thread::sleep(Duration::from_millis(100));
    while rx.try_recv().is_ok() {}
    write(&root.join("src/after.rs"), "x");
    assert!(rx.recv_timeout(quiet).is_err(), "reported after the watch was dropped");
}
