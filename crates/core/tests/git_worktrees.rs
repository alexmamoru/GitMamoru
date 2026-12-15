mod common;

use common::{Sandbox, write};
use gitmamoru_core::git::worktrees::{self, WorktreeBranch};

#[test]
fn create_list_and_remove_worktrees() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["branch", "feature"]);
    let one = sandbox.path("wt one");
    let two = sandbox.path("wt-two");

    worktrees::add(&git, &root, one.to_str().unwrap(), &WorktreeBranch::Existing { name: "feature".into() }).unwrap();
    worktrees::add(
        &git,
        &root,
        two.to_str().unwrap(),
        &WorktreeBranch::New { name: "topic".into(), start: "HEAD".into() },
    )
    .unwrap();
    // A branch checked out elsewhere is refused by Git (WT-5).
    let three = sandbox.path("wt-three");
    assert!(
        worktrees::add(&git, &root, three.to_str().unwrap(), &WorktreeBranch::Existing { name: "feature".into() })
            .is_err()
    );
    // Relative or non-empty folders are refused.
    assert!(worktrees::add(&git, &root, "relative", &WorktreeBranch::Existing { name: "main".into() }).is_err());

    write(&one.join("README.md"), "changed\n");
    write(&one.join("new.txt"), "new\n");
    let list = worktrees::list(&git, &root).unwrap();
    assert_eq!(list.len(), 3);
    assert!(list[0].main && list[0].current && list[0].branch.as_deref() == Some("main"));
    let first = list.iter().find(|w| w.branch.as_deref() == Some("feature")).unwrap();
    assert_eq!(first.changes, Some(2));
    assert_eq!(first.added, Some(1), "new.txt is new, README.md modified");
    assert!(!first.main && !first.current);
    let second = list.iter().find(|w| w.branch.as_deref() == Some("topic")).unwrap();
    assert_eq!(second.changes, Some(0));

    // Uncommitted work blocks the removal (WT-6); a clean worktree goes.
    assert!(worktrees::remove(&git, &root, &first.path).is_err());
    assert!(one.join("new.txt").exists());
    worktrees::remove(&git, &root, &second.path).unwrap();
    assert!(!two.exists());
    assert!(worktrees::remove(&git, &root, &list[0].path).is_err(), "not the main one");

    // A worktree whose folder is gone is pruned.
    std::fs::remove_dir_all(&one).unwrap();
    assert!(worktrees::list(&git, &root).unwrap().iter().any(|w| w.prunable));
    worktrees::prune(&git, &root).unwrap();
    assert_eq!(worktrees::list(&git, &root).unwrap().len(), 1);
}
