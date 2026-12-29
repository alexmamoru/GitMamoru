mod common;

use std::path::Path;

use common::{Sandbox, write};
use gitmamoru_core::git::interactive::{self, RebaseAction, RebaseStep};
use gitmamoru_core::git::repository::inspect;

fn commit(sandbox: &Sandbox, root: &Path, file: &str, message: &str) -> String {
    write(&root.join(file), &format!("{message}\n"));
    sandbox.sh(root, &["add", file]);
    sandbox.sh(root, &["commit", "-qm", message]);
    sandbox.sh(root, &["rev-parse", "HEAD"]).trim().to_owned()
}

fn step(oid: &str, action: RebaseAction) -> RebaseStep {
    RebaseStep { oid: oid.to_owned(), action, message: None }
}

fn subjects(sandbox: &Sandbox, root: &Path) -> Vec<String> {
    sandbox.sh(root, &["log", "--format=%s", "--reverse"]).lines().map(str::to_owned).collect()
}

#[test]
fn reorders_rewords_squashes_and_drops() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let base = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    let a = commit(&sandbox, &root, "a.txt", "A");
    let b = commit(&sandbox, &root, "b.txt", "B");
    let c = commit(&sandbox, &root, "c.txt", "C");
    let d = commit(&sandbox, &root, "d.txt", "D");
    write(&root.join("local.txt"), "untracked\n");
    write(&root.join("README.md"), "local edit\n");

    let plan = interactive::plan(&git, &root, &base).unwrap();
    assert_eq!(plan.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(), ["A", "B", "C", "D"]);

    let steps = vec![
        step(&c, RebaseAction::Pick),
        RebaseStep { oid: a.clone(), action: RebaseAction::Reword, message: Some("A, reworded\n\nbody".into()) },
        step(&b, RebaseAction::Squash),
        step(&d, RebaseAction::Drop),
    ];
    let kept = interactive::run(&git, &root, &base, &steps).unwrap();
    assert!(!kept);
    assert_eq!(subjects(&sandbox, &root), ["Initial commit", "C", "A, reworded"]);
    let message = sandbox.sh(&root, &["log", "-1", "--format=%B"]);
    assert!(message.starts_with("A, reworded\n\nbody\n\nB"), "squash keeps both messages: {message:?}");
    assert!(!message.contains('#'), "no comment lines: {message:?}");
    assert!(!root.join("d.txt").exists(), "D was dropped");
    assert!(root.join("b.txt").exists() && root.join("a.txt").exists());
    assert_eq!(std::fs::read_to_string(root.join("README.md")).unwrap(), "local edit\n", "local changes back");
    assert!(root.join("local.txt").exists());
}

#[test]
fn fixup_and_edit_stop() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let base = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    let a = commit(&sandbox, &root, "a.txt", "A");
    let b = commit(&sandbox, &root, "b.txt", "B");
    let c = commit(&sandbox, &root, "c.txt", "C");
    let steps = vec![step(&a, RebaseAction::Pick), step(&b, RebaseAction::Fixup), step(&c, RebaseAction::Edit)];
    interactive::run(&git, &root, &base, &steps).unwrap();
    assert!(inspect(&git, &root).unwrap().operation.is_some(), "stopped at C to edit it");
    sandbox.sh(&root, &["-c", "core.editor=true", "rebase", "--continue"]);
    assert_eq!(subjects(&sandbox, &root), ["Initial commit", "A", "C"]);
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--skip=1", "--format=%B"]).trim(), "A");
}

#[test]
fn refuses_plans_that_do_not_match() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let base = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    let a = commit(&sandbox, &root, "a.txt", "A");
    let b = commit(&sandbox, &root, "b.txt", "B");
    let head = sandbox.sh(&root, &["rev-parse", "HEAD"]);

    // A commit left out, a commit twice, a squash first, an empty reword.
    assert!(interactive::run(&git, &root, &base, &[step(&a, RebaseAction::Pick)]).is_err());
    assert!(
        interactive::run(&git, &root, &base, &[step(&a, RebaseAction::Pick), step(&a, RebaseAction::Pick)]).is_err()
    );
    assert!(
        interactive::run(&git, &root, &base, &[step(&a, RebaseAction::Squash), step(&b, RebaseAction::Pick)]).is_err()
    );
    assert!(
        interactive::run(&git, &root, &base, &[step(&a, RebaseAction::Reword), step(&b, RebaseAction::Pick)]).is_err()
    );
    // A base that is not below HEAD.
    sandbox.sh(&root, &["switch", "-q", "-c", "other", &base]);
    let other = commit(&sandbox, &root, "o.txt", "O");
    sandbox.sh(&root, &["switch", "-q", "main"]);
    assert!(interactive::plan(&git, &root, &other).is_err());
    assert!(interactive::plan(&git, &root, "--all").is_err());
    assert_eq!(sandbox.sh(&root, &["rev-parse", "HEAD"]), head, "nothing changed");
}

#[test]
fn a_squash_step_can_bring_the_combined_message() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let base = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    let a = commit(&sandbox, &root, "a.txt", "A");
    let b = commit(&sandbox, &root, "b.txt", "B");
    let c = commit(&sandbox, &root, "c.txt", "C");
    let steps = vec![
        step(&a, RebaseAction::Pick),
        step(&b, RebaseAction::Squash),
        RebaseStep { oid: c, action: RebaseAction::Squash, message: Some("A\n\nA\nB\nC".into()) },
    ];
    interactive::run(&git, &root, &base, &steps).unwrap();
    assert_eq!(subjects(&sandbox, &root), ["Initial commit", "A"]);
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%B"]).trim(), "A\n\nA\nB\nC");
}

#[test]
fn messages_that_start_with_a_hash_are_squashed_and_reworded() {
    // `#` is Git's comment character: lines that start with it would be
    // dropped, and a squash of two such messages refused as empty.
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let base = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    let a = commit(&sandbox, &root, "a.txt", "#1234 - first");
    let b = commit(&sandbox, &root, "b.txt", "#1234 - second");
    let c = commit(&sandbox, &root, "c.txt", "C");
    write(&root.join("README.md"), "local edit\n");

    let steps = vec![
        step(&a, RebaseAction::Pick),
        step(&b, RebaseAction::Squash),
        RebaseStep { oid: c, action: RebaseAction::Reword, message: Some("#5678 - third".into()) },
    ];
    interactive::run(&git, &root, &base, &steps).unwrap();
    assert_eq!(inspect(&git, &root).unwrap().operation, None);
    assert_eq!(subjects(&sandbox, &root), ["Initial commit", "#1234 - first", "#5678 - third"]);
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%B", "HEAD~1"]).trim(), "#1234 - first\n\n#1234 - second");
    assert_eq!(std::fs::read_to_string(root.join("README.md")).unwrap(), "local edit\n");
}
