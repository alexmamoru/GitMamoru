mod common;

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::branches::{
    checkout, checkout_detached, checkout_remote, create, delete, rename, set_upstream,
};
use gitmamoru_core::git::repository::snapshot;
use gitmamoru_core::git::status::Head;

fn head(sandbox: &Sandbox, root: &std::path::Path) -> Head {
    snapshot(&sandbox.git(), root, 0).unwrap().head
}

#[test]
fn create_checkout_rename_delete() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let first = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    write(&root.join("b.txt"), "b");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "second"]);

    create(&git, &root, "feature/x", Some(&first), false).unwrap();
    assert_eq!(sandbox.sh(&root, &["rev-parse", "feature/x"]).trim(), first, "created at the chosen commit");
    assert!(matches!(head(&sandbox, &root), Head::Branch { ref name, .. } if name == "main"));

    create(&git, &root, "topic", None, true).unwrap();
    assert!(matches!(head(&sandbox, &root), Head::Branch { ref name, .. } if name == "topic"));
    checkout(&git, &root, "main").unwrap();
    rename(&git, &root, "topic", "topic-renamed").unwrap();
    assert!(sandbox.sh(&root, &["branch", "--list", "topic-renamed"]).contains("topic-renamed"));

    // feature/x is behind main (merged); topic-renamed is at main: both delete without force.
    delete(&git, &root, "feature/x", false).unwrap();

    assert!(create(&git, &root, "bad..name", None, false).is_err());
    assert!(create(&git, &root, "-f", None, false).is_err());
    assert!(checkout(&git, &root, "--orphan").is_err());
}

#[test]
fn unmerged_branches_need_force() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    create(&git, &root, "work", None, true).unwrap();
    write(&root.join("w.txt"), "w");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "work"]);
    checkout(&git, &root, "main").unwrap();

    let err = AppError::from(delete(&git, &root, "work", false).unwrap_err());
    assert_eq!(err.code, ErrorCode::NotMerged);
    delete(&git, &root, "work", true).unwrap();
    assert!(sandbox.sh(&root, &["branch", "--list", "work"]).trim().is_empty());
}

#[test]
fn checkout_refuses_to_overwrite_local_changes() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    create(&git, &root, "other", None, true).unwrap();
    write(&root.join("README.md"), "other\n");
    sandbox.sh(&root, &["commit", "-qam", "other"]);
    checkout(&git, &root, "main").unwrap();
    write(&root.join("README.md"), "my unsaved work\n");

    let err = AppError::from(checkout(&git, &root, "other").unwrap_err());
    assert_eq!(err.code, ErrorCode::LocalChanges);
    assert_eq!(std::fs::read_to_string(root.join("README.md")).unwrap(), "my unsaved work\n");
}

#[test]
fn remote_branches_detached_head_and_upstream() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let origin = sandbox.repo("origin");
    sandbox.sh(&origin, &["branch", "feature"]);
    let clone = sandbox.path("clone");
    let url = format!("file://{}", origin.display());
    sandbox.sh(sandbox.dir.path(), &["clone", "-q", &url, clone.to_str().unwrap()]);

    checkout_remote(&git, &clone, "origin/feature", "feature").unwrap();
    let snap = snapshot(&git, &clone, 0).unwrap();
    assert!(matches!(snap.head, Head::Branch { ref name, .. } if name == "feature"));
    assert_eq!(snap.upstream.unwrap().name, "origin/feature");

    set_upstream(&git, &clone, "feature", None).unwrap();
    assert!(snapshot(&git, &clone, 0).unwrap().upstream.is_none());
    set_upstream(&git, &clone, "feature", Some("origin/main")).unwrap();
    assert_eq!(snapshot(&git, &clone, 0).unwrap().upstream.unwrap().name, "origin/main");

    let oid = sandbox.sh(&clone, &["rev-parse", "HEAD"]).trim().to_owned();
    checkout_detached(&git, &clone, &oid).unwrap();
    assert!(matches!(head(&sandbox, &clone), Head::Detached { .. }));
}

#[test]
fn a_remote_branch_with_a_local_namesake_uses_it() {
    use gitmamoru_core::git::branches::RemoteCheckout;
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let origin = sandbox.repo("origin");
    sandbox.sh(&origin, &["branch", "prod"]);
    let clone = sandbox.path("clone");
    let url = format!("file://{}", origin.display());
    sandbox.sh(sandbox.dir.path(), &["clone", "-q", &url, clone.to_str().unwrap()]);
    assert_eq!(checkout_remote(&git, &clone, "origin/prod", "prod").unwrap(), RemoteCheckout::Created);
    sandbox.sh(&clone, &["switch", "-q", "main"]);
    assert_eq!(checkout_remote(&git, &clone, "origin/prod", "prod").unwrap(), RemoteCheckout::Switched);
    sandbox.sh(&clone, &["switch", "-q", "main"]);

    // prod moves on the server: the local prod is behind.
    sandbox.sh(&origin, &["switch", "-q", "prod"]);
    write(&origin.join("new.txt"), "new\n");
    sandbox.sh(&origin, &["add", "new.txt"]);
    sandbox.sh(&origin, &["commit", "-qm", "on prod"]);
    sandbox.sh(&clone, &["fetch", "-q"]);
    let remote = sandbox.sh(&clone, &["rev-parse", "origin/prod"]).trim().to_owned();
    assert_eq!(checkout_remote(&git, &clone, "origin/prod", "prod").unwrap(), RemoteCheckout::FastForwarded);
    assert!(matches!(head(&sandbox, &clone), Head::Branch { ref name, .. } if name == "prod"));
    assert_eq!(sandbox.sh(&clone, &["rev-parse", "HEAD"]).trim(), remote);

    // Behind while checked out: fast-forwarded in place.
    sandbox.sh(&origin, &["commit", "-q", "--allow-empty", "-m", "more"]);
    sandbox.sh(&clone, &["fetch", "-q"]);
    let remote = sandbox.sh(&clone, &["rev-parse", "origin/prod"]).trim().to_owned();
    assert_eq!(checkout_remote(&git, &clone, "origin/prod", "prod").unwrap(), RemoteCheckout::FastForwarded);
    assert_eq!(sandbox.sh(&clone, &["rev-parse", "HEAD"]).trim(), remote);

    // A local commit of its own: switched to as it is, nothing lost.
    sandbox.sh(&clone, &["commit", "-q", "--allow-empty", "-m", "mine"]);
    let mine = sandbox.sh(&clone, &["rev-parse", "HEAD"]).trim().to_owned();
    sandbox.sh(&origin, &["commit", "-q", "--allow-empty", "-m", "theirs"]);
    sandbox.sh(&clone, &["fetch", "-q"]);
    sandbox.sh(&clone, &["switch", "-q", "main"]);
    assert_eq!(checkout_remote(&git, &clone, "origin/prod", "prod").unwrap(), RemoteCheckout::Diverged);
    assert_eq!(sandbox.sh(&clone, &["rev-parse", "HEAD"]).trim(), mine);
}

#[test]
fn a_branch_not_checked_out_is_fast_forwarded_to_the_current_one() {
    use gitmamoru_core::git::branches::fast_forward_branch;
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["branch", "prod"]);
    sandbox.sh(&root, &["commit", "-q", "--allow-empty", "-m", "ahead"]);
    let tip = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    fast_forward_branch(&git, &root, "prod", "main").unwrap();
    assert_eq!(sandbox.sh(&root, &["rev-parse", "prod"]).trim(), tip);
    assert!(matches!(head(&sandbox, &root), Head::Branch { ref name, .. } if name == "main"));

    // prod with a commit of its own: refused, nothing moves.
    sandbox.sh(&root, &["switch", "-q", "prod"]);
    sandbox.sh(&root, &["commit", "-q", "--allow-empty", "-m", "prod only"]);
    let prod = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    sandbox.sh(&root, &["switch", "-q", "main"]);
    sandbox.sh(&root, &["commit", "-q", "--allow-empty", "-m", "main only"]);
    assert!(fast_forward_branch(&git, &root, "prod", "main").is_err());
    assert_eq!(sandbox.sh(&root, &["rev-parse", "prod"]).trim(), prod);
    assert!(fast_forward_branch(&git, &root, "main", "main").is_err());
}

#[test]
fn a_refused_checkout_of_a_remote_branch_moves_nothing() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["branch", "topic"]);
    sandbox.sh(&root, &["switch", "-qc", "ahead"]);
    write(&root.join("README.md"), "theirs\n");
    sandbox.sh(&root, &["commit", "-qam", "theirs"]);
    sandbox.sh(&root, &["update-ref", "refs/remotes/origin/topic", "HEAD"]);
    sandbox.sh(&root, &["switch", "-q", "main"]);
    write(&root.join("README.md"), "mine\n");
    let before = sandbox.sh(&root, &["rev-parse", "topic"]);
    assert!(checkout_remote(&git, &root, "origin/topic", "topic").is_err());
    assert_eq!(sandbox.sh(&root, &["rev-parse", "topic"]), before);
}
