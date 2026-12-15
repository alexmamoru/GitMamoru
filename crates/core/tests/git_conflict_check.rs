mod common;

use common::{Sandbox, write};
use gitmamoru_core::git::conflict_check;

#[test]
fn detects_a_future_conflict_without_touching_anything() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let server = sandbox.path("server.git");
    sandbox.sh(&sandbox.path(""), &["init", "-q", "--bare", server.to_str().unwrap()]);
    sandbox.sh(&root, &["remote", "add", "origin", server.to_str().unwrap()]);
    sandbox.sh(&root, &["push", "-q", "-u", "origin", "main"]);
    sandbox.sh(&root, &["remote", "set-head", "origin", "main"]);
    assert_eq!(conflict_check::default_target(&git, &root).unwrap().as_deref(), Some("origin/main"));

    // main moves on the remote; a feature branch changes the same line.
    write(&root.join("README.md"), "main side\n");
    sandbox.sh(&root, &["commit", "-qam", "main"]);
    sandbox.sh(&root, &["push", "-q"]);
    sandbox.sh(&root, &["switch", "-q", "-c", "feature", "HEAD~1"]);
    write(&root.join("README.md"), "feature side\n");
    write(&root.join("other.txt"), "x\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "feature"]);
    let status_before = sandbox.sh(&root, &["status", "--porcelain"]);

    let found = conflict_check::check(&git, &root, "origin/main").unwrap().unwrap();
    assert_eq!(found.files, ["README.md"]);
    assert_eq!(sandbox.sh(&root, &["status", "--porcelain"]), status_before, "nothing was touched");

    // A clean merge reports no files.
    sandbox.sh(&root, &["switch", "-q", "-c", "clean", "main"]);
    write(&root.join("new.txt"), "n\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "clean"]);
    assert!(conflict_check::check(&git, &root, "origin/main").unwrap().unwrap().files.is_empty());

    assert!(conflict_check::check(&git, &root, "nope").is_err());
    assert!(conflict_check::check(&git, &root, "--all").is_err());
}

#[test]
fn merge_preview_leaves_out_what_the_target_already_has() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let base = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    // "shared" reaches both sides; the feature also changes its own file.
    sandbox.sh(&root, &["switch", "-q", "-c", "shared"]);
    write(&root.join("shared.txt"), "s\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "shared"]);
    sandbox.sh(&root, &["switch", "-q", "-c", "feature", &base]);
    sandbox.sh(&root, &["merge", "-q", "--no-edit", "--no-ff", "shared"]);
    write(&root.join("own.txt"), "o\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "own"]);
    sandbox.sh(&root, &["switch", "-q", "main"]);
    sandbox.sh(&root, &["merge", "-q", "--no-edit", "--no-ff", "shared"]);
    let target = sandbox.sh(&root, &["rev-parse", "main"]).trim().to_owned();
    let feature = sandbox.sh(&root, &["rev-parse", "feature"]).trim().to_owned();

    let tree = conflict_check::merge_preview(&git, &root, &target, &feature).unwrap().unwrap();
    let changed = sandbox.sh(&root, &["diff", "--name-only", &target, &tree]);
    assert_eq!(changed.trim(), "own.txt");

    // Conflicting sides give none.
    write(&root.join("own.txt"), "main\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "main own"]);
    let target = sandbox.sh(&root, &["rev-parse", "main"]).trim().to_owned();
    assert!(conflict_check::merge_preview(&git, &root, &target, &feature).unwrap().is_none());
    assert!(conflict_check::merge_preview(&git, &root, "--all", &feature).is_err());
}
