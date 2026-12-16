//! Phase 8 scenarios (REQUIREMENTS §24 Phase 8, TEST-3, SEC-19): repositories
//! the application must handle without errors or surprises, built here so
//! each one is reproducible.

mod common;

use std::fs;

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::GitError;
use gitmamoru_core::git::repository::{inspect, snapshot};

fn code(err: GitError) -> ErrorCode {
    AppError::from(err).code
}

/// SEC-19: Git's own ownership check (`safe.directory`) is respected: a
/// repository owned by someone else is refused with its own message, and the
/// application never adds `safe.directory` to get past it.
#[test]
fn a_repository_of_another_owner_is_refused() {
    let sandbox = Sandbox::new();
    let root = sandbox.repo("r");
    // Git's test switch makes every repository look owned by someone else.
    let git = sandbox.git().with_env("GIT_TEST_ASSUME_DIFFERENT_OWNER", "1");
    assert_eq!(code(inspect(&git, &root).unwrap_err()), ErrorCode::UnsafeRepository);
    assert_eq!(code(snapshot(&git, &root, 10).unwrap_err()), ErrorCode::UnsafeRepository);
    // Without the switch the same repository opens.
    assert!(inspect(&sandbox.git(), &root).is_ok());
}

/// The source never passes a `safe.directory` override to Git.
#[test]
fn the_ownership_check_is_never_bypassed_in_the_source() {
    let crate_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut stack = vec![crate_dir.join("src"), crate_dir.join("../../src-tauri/src")];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().is_some_and(|e| e == "rs") {
                let text = fs::read_to_string(&path).unwrap();
                assert!(!text.contains(&["safe", ".directory"].concat()), "{} mentions it", path.display());
            }
        }
    }
}

/// A criss-cross merge (two merge bases) opens, and its graph is complete.
#[test]
fn criss_cross_merges_open() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-q", "-c", "a"]);
    write(&root.join("a.txt"), "a\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "a1"]);
    sandbox.sh(&root, &["switch", "-q", "-c", "b", "main"]);
    write(&root.join("b.txt"), "b\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "b1"]);
    // Each side merges the other's first commit: two merge bases.
    sandbox.sh(&root, &["merge", "-q", "--no-ff", "--no-edit", "a"]);
    sandbox.sh(&root, &["switch", "-q", "a"]);
    sandbox.sh(&root, &["merge", "-q", "--no-ff", "--no-edit", "b~1"]);
    let bases = sandbox.sh(&root, &["merge-base", "--all", "a", "b"]);
    assert_eq!(bases.lines().count(), 2, "a criss-cross history");
    let snap = snapshot(&git, &root, 100).unwrap();
    assert!(snap.changes.is_some());
    // Merging them again works (Git's recursive strategy), with nothing to resolve.
    sandbox.sh(&root, &["merge", "-q", "--no-edit", "b"]);
}

/// Without a Git executable the application says so instead of failing oddly.
#[test]
fn a_missing_git_is_reported() {
    let missing = std::path::Path::new("/nonexistent/bin/git");
    let found = gitmamoru_core::git::detect::locate(Some(missing));
    assert!(found.is_err(), "a missing executable is not accepted");
}

/// A fetch from a server that does not answer ends with a network error.
#[test]
fn an_unreachable_remote_is_a_network_error() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    // Port 9 (discard) on localhost: nothing listens, the connection is refused.
    sandbox.sh(&root, &["remote", "add", "origin", "http://127.0.0.1:9/x.git"]);
    let cancel = gitmamoru_core::git::CancelToken::new();
    let mut sink = |_| {};
    let run = gitmamoru_core::git::sync::RemoteRun { askpass: None, cancel: &cancel, on_progress: &mut sink };
    let failed = gitmamoru_core::git::sync::fetch(&git, &root, Some("origin"), false, run).unwrap_err();
    assert_eq!(code(failed), ErrorCode::Network);
}

/// PERF-11: the commit-graph cache is found once written, and writing it
/// leaves the history and the working tree as they were.
#[test]
fn the_commit_graph_is_written_on_request() {
    use gitmamoru_core::git::commit_graph::{has_commit_graph, write_commit_graph};
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("a.txt"), "changed\n");
    let common = root.join(".git");
    assert!(!has_commit_graph(&common));
    let before = sandbox.sh(&root, &["rev-parse", "HEAD"]);
    write_commit_graph(&git, &root).unwrap();
    assert!(has_commit_graph(&common));
    assert_eq!(sandbox.sh(&root, &["rev-parse", "HEAD"]), before);
    assert_eq!(sandbox.sh(&root, &["status", "--porcelain"]).trim(), "?? a.txt");
}
