mod common;

use std::fs;

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::stash::{self, StashRequest};

#[test]
fn push_list_apply_pop_and_drop() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "changed\n");
    write(&root.join("new.txt"), "untracked\n");

    // Without untracked files the new file stays.
    stash::push(&git, &root, &StashRequest { message: Some("first".into()), ..Default::default() }).unwrap();
    assert!(root.join("new.txt").exists());
    let list = stash::list(&git, &root).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].message, "first");

    // With untracked files it goes into the stash too.
    stash::push(&git, &root, &StashRequest { message: None, include_untracked: true, paths: vec![] }).unwrap();
    assert!(!root.join("new.txt").exists());
    let list = stash::list(&git, &root).unwrap();
    assert_eq!(list.len(), 2);
    let first = list.iter().find(|e| e.message == "first").unwrap().oid.clone();
    let second = list[0].oid.clone();

    // Addressed by id: still found after the list moved.
    stash::pop(&git, &root, &second, false).unwrap();
    assert!(root.join("new.txt").exists());
    assert_eq!(stash::list(&git, &root).unwrap().len(), 1);

    fs::remove_file(root.join("new.txt")).unwrap();
    stash::apply(&git, &root, &first, false).unwrap();
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "changed\n");
    assert_eq!(stash::list(&git, &root).unwrap().len(), 1, "apply keeps the stash");

    stash::drop(&git, &root, &first).unwrap();
    assert!(stash::list(&git, &root).unwrap().is_empty());
    assert!(stash::drop(&git, &root, &first).is_err());
}

#[test]
fn stash_only_some_files() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "changed\n");
    write(&root.join("a b.txt"), "x\n");
    write(&root.join("*.txt"), "literal\n");
    sandbox.sh(&root, &["add", "--", "a b.txt"]);
    stash::push(&git, &root, &StashRequest { message: None, include_untracked: true, paths: vec!["*.txt".into()] })
        .unwrap();
    assert!(!root.join("*.txt").exists());
    assert!(root.join("a b.txt").exists(), "a literal * must not match other files");
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "changed\n");
}

#[test]
fn a_conflicting_pop_keeps_the_stash() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "stashed\n");
    stash::push(&git, &root, &StashRequest::default()).unwrap();
    let oid = stash::list(&git, &root).unwrap()[0].oid.clone();
    write(&root.join("README.md"), "committed\n");
    sandbox.sh(&root, &["commit", "-qam", "other"]);

    let error = AppError::from(stash::pop(&git, &root, &oid, false).unwrap_err());
    assert_eq!(error.code, ErrorCode::Conflict);
    assert_eq!(stash::list(&git, &root).unwrap().len(), 1);
}
