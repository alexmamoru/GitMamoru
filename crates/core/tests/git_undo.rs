mod common;

use std::path::Path;

use common::{Sandbox, write};
use gitmamoru_core::git::undo::{self, UndoMode, UndoStep};
use gitmamoru_core::git::{Git, GitError};

/// Runs `work` between two snapshots and returns the recorded step.
fn record(git: &Git, root: &Path, work: impl FnOnce()) -> UndoStep {
    let before = undo::snapshot(git, root).unwrap();
    work();
    undo::finish(git, root, &before).unwrap().expect("something changed")
}

fn undo_step(git: &Git, root: &Path, step: &UndoStep, mode: UndoMode) -> Result<(), GitError> {
    undo::restore(git, root, &step.after, &step.before, mode)
}

fn redo_step(git: &Git, root: &Path, step: &UndoStep, mode: UndoMode) -> Result<(), GitError> {
    undo::restore(git, root, &step.before, &step.after, mode)
}

#[test]
fn commit_is_undone_softly_and_redone() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let base = sandbox.sh(&root, &["rev-parse", "HEAD"]);
    let step = record(&git, &root, || {
        write(&root.join("a.txt"), "a\n");
        sandbox.sh(&root, &["add", "a.txt"]);
        sandbox.sh(&root, &["commit", "-qm", "add a"]);
    });
    let made = sandbox.sh(&root, &["rev-parse", "HEAD"]);
    assert_eq!(step.before.branches.len(), 1, "only main changed");

    undo_step(&git, &root, &step, UndoMode::Soft).unwrap();
    assert_eq!(sandbox.sh(&root, &["rev-parse", "HEAD"]), base);
    assert_eq!(sandbox.sh(&root, &["status", "--porcelain"]), "A  a.txt\n", "the changes stay staged");

    redo_step(&git, &root, &step, UndoMode::Soft).unwrap();
    assert_eq!(sandbox.sh(&root, &["rev-parse", "HEAD"]), made);
    assert_eq!(sandbox.sh(&root, &["status", "--porcelain"]), "");

    // A second redo starts from the wrong state and is refused.
    assert!(matches!(redo_step(&git, &root, &step, UndoMode::Soft), Err(GitError::Stale(_))));
}

#[test]
fn checkout_rename_and_branch_creation_are_reversed() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");

    let create = record(&git, &root, || {
        sandbox.sh(&root, &["switch", "-q", "-c", "feature"]);
    });
    let rename = record(&git, &root, || {
        sandbox.sh(&root, &["branch", "-m", "feature", "topic"]);
    });
    write(&root.join("local.txt"), "untracked\n");

    undo_step(&git, &root, &rename, UndoMode::Keep).unwrap();
    assert_eq!(sandbox.sh(&root, &["branch", "--show-current"]), "feature\n");
    assert!(sandbox.sh(&root, &["branch", "--list", "topic"]).is_empty());

    undo_step(&git, &root, &create, UndoMode::Keep).unwrap();
    assert_eq!(sandbox.sh(&root, &["branch", "--show-current"]), "main\n");
    assert!(sandbox.sh(&root, &["branch", "--list", "feature"]).is_empty());
    assert!(root.join("local.txt").exists(), "local files are untouched");

    redo_step(&git, &root, &create, UndoMode::Keep).unwrap();
    redo_step(&git, &root, &rename, UndoMode::Keep).unwrap();
    assert_eq!(sandbox.sh(&root, &["branch", "--show-current"]), "topic\n");
}

#[test]
fn hard_reset_and_branch_delete_are_reversed() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("a.txt"), "1\n");
    sandbox.sh(&root, &["add", "a.txt"]);
    sandbox.sh(&root, &["commit", "-qm", "one"]);
    let tip = sandbox.sh(&root, &["rev-parse", "HEAD"]);
    sandbox.sh(&root, &["branch", "side"]);

    let reset = record(&git, &root, || {
        sandbox.sh(&root, &["reset", "-q", "--hard", "HEAD~1"]);
    });
    let delete = record(&git, &root, || {
        sandbox.sh(&root, &["branch", "-q", "-D", "side"]);
    });

    undo_step(&git, &root, &delete, UndoMode::Keep).unwrap();
    assert_eq!(sandbox.sh(&root, &["rev-parse", "side"]), tip);
    undo_step(&git, &root, &reset, UndoMode::Keep).unwrap();
    assert_eq!(sandbox.sh(&root, &["rev-parse", "HEAD"]), tip);
    assert_eq!(std::fs::read_to_string(root.join("a.txt")).unwrap(), "1\n");
}

#[test]
fn refuses_when_the_repository_moved_or_changes_would_be_lost() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let step = record(&git, &root, || {
        write(&root.join("a.txt"), "1\n");
        sandbox.sh(&root, &["add", "a.txt"]);
        sandbox.sh(&root, &["commit", "-qm", "one"]);
    });
    write(&root.join("a.txt"), "2\n");
    sandbox.sh(&root, &["commit", "-qam", "two"]);
    assert!(matches!(undo_step(&git, &root, &step, UndoMode::Keep), Err(GitError::Stale(_))));

    // Undoing "two" with a local edit of the same file: Git refuses, nothing moves.
    let before = undo::snapshot(&git, &root).unwrap();
    let mut two = undo::finish(&git, &root, &before).unwrap();
    assert!(two.is_none(), "nothing changed");
    sandbox.sh(&root, &["reset", "-q", "--hard", "HEAD~1"]);
    two = undo::finish(&git, &root, &before).unwrap();
    let two = two.unwrap();
    write(&root.join("a.txt"), "local\n");
    assert!(redo_step(&git, &root, &two, UndoMode::Keep).is_err());
    assert_eq!(std::fs::read_to_string(root.join("a.txt")).unwrap(), "local\n");

    // Forged input is rejected before Git runs.
    let mut forged = two.clone();
    forged.after.head_oid = Some("--all".to_owned());
    assert!(matches!(redo_step(&git, &root, &forged, UndoMode::Keep), Err(GitError::InvalidInput(_))));
}

#[test]
fn a_discard_is_undone_from_stored_contents() {
    use gitmamoru_core::git::staging;
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "unstaged edit\n");
    std::fs::create_dir_all(root.join("dir")).unwrap();
    write(&root.join("dir/new.txt"), "untracked\n");
    let files = vec!["README.md".to_owned(), "dir/new.txt".to_owned()];

    let before = undo::files_snapshot(&git, &root, &files).unwrap().unwrap();
    staging::discard(&git, &root, &files).unwrap();
    let after = undo::files_snapshot(&git, &root, &files).unwrap().unwrap();
    assert_eq!(std::fs::read_to_string(root.join("README.md")).unwrap(), "hello\n");
    assert!(!root.join("dir/new.txt").exists());

    undo::files_restore(&git, &root, &after, &before).unwrap();
    assert_eq!(std::fs::read_to_string(root.join("README.md")).unwrap(), "unstaged edit\n");
    assert_eq!(std::fs::read_to_string(root.join("dir/new.txt")).unwrap(), "untracked\n");

    // Redo discards again; a file edited in between blocks it.
    write(&root.join("README.md"), "edited again\n");
    assert!(matches!(undo::files_restore(&git, &root, &before, &after), Err(GitError::Stale(_))));
    write(&root.join("README.md"), "unstaged edit\n");
    undo::files_restore(&git, &root, &before, &after).unwrap();
    assert_eq!(std::fs::read_to_string(root.join("README.md")).unwrap(), "hello\n");

    // Paths outside the repository are refused.
    let outside = vec!["../x".to_owned()];
    assert!(undo::files_snapshot(&git, &root, &outside).is_err());
}

#[test]
fn a_refused_step_to_another_branch_changes_nothing() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let step = record(&git, &root, || {
        sandbox.sh(&root, &["branch", "-m", "main", "renamed"]);
    });
    // Git switches no branch while a file has a conflict.
    let oid = sandbox.sh(&root, &["rev-parse", "HEAD:README.md"]);
    let entry = format!("100644 {} 2\tREADME.md\n", oid.trim());
    let mut update = std::process::Command::new("git")
        .args(["update-index", "--index-info"])
        .current_dir(&root)
        .stdin(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let zero = format!("0 {} 0\tREADME.md\n", "0".repeat(40));
    std::io::Write::write_all(&mut update.stdin.take().unwrap(), (zero + &entry).as_bytes()).unwrap();
    assert!(update.wait().unwrap().success());

    let before = undo::snapshot(&git, &root).unwrap();
    assert!(undo_step(&git, &root, &step, UndoMode::Keep).is_err());
    assert_eq!(undo::snapshot(&git, &root).unwrap(), before);
}
