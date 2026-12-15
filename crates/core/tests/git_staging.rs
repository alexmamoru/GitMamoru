mod common;

use std::fs;
use std::os::unix::fs::PermissionsExt;

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::repository::snapshot;
use gitmamoru_core::git::staging::{self, commit, discard, last_message, stage, stage_all, unstage, unstage_all};
use gitmamoru_core::git::status::ChangeKind;

fn status(sandbox: &Sandbox, root: &std::path::Path) -> String {
    sandbox.sh(root, &["status", "--porcelain=v1", "--untracked-files=all"])
}

#[test]
fn stages_and_unstages_files_with_any_name() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    for name in ["*.txt", ":colon", "with space.md", "ü.rs"] {
        write(&root.join(name), "x\n");
    }
    write(&root.join("other.txt"), "must stay untracked\n");
    stage(&git, &root, &["*.txt".into(), ":colon".into(), "with space.md".into(), "ü.rs".into()]).unwrap();
    let changes = snapshot(&git, &root, 100).unwrap().changes.unwrap();
    assert_eq!(changes.staged, 4, "a literal * must not match other.txt");
    assert_eq!(changes.untracked, 1);

    unstage(&git, &root, &["*.txt".into()]).unwrap();
    assert_eq!(snapshot(&git, &root, 100).unwrap().changes.unwrap().staged, 3);

    // Deletions are staged too.
    fs::remove_file(root.join("README.md")).unwrap();
    stage(&git, &root, &["README.md".into()]).unwrap();
    let entries = snapshot(&git, &root, 100).unwrap().changes.unwrap().entries;
    assert!(entries.iter().any(|e| e.path == "README.md" && e.index == Some(ChangeKind::Deleted)));

    assert!(stage(&git, &root, &["../outside".into()]).is_err());
}

#[test]
fn stage_and_unstage_all_including_before_the_first_commit() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let empty = sandbox.path("empty");
    fs::create_dir(&empty).unwrap();
    sandbox.sh(&empty, &["init", "-q"]);
    write(&empty.join("a.txt"), "a");
    write(&empty.join("b/c.txt"), "c");
    stage_all(&git, &empty).unwrap();
    assert_eq!(snapshot(&git, &empty, 10).unwrap().changes.unwrap().staged, 2);
    unstage(&git, &empty, &["a.txt".into()]).unwrap();
    assert_eq!(snapshot(&git, &empty, 10).unwrap().changes.unwrap().staged, 1);
    unstage_all(&git, &empty).unwrap();
    let changes = snapshot(&git, &empty, 10).unwrap().changes.unwrap();
    assert_eq!((changes.staged, changes.untracked), (0, 2));

    let root = sandbox.repo("r");
    write(&root.join("README.md"), "changed\n");
    write(&root.join("new.txt"), "n\n");
    stage_all(&git, &root).unwrap();
    assert_eq!(snapshot(&git, &root, 10).unwrap().changes.unwrap().staged, 2);
    unstage_all(&git, &root).unwrap();
    assert_eq!(snapshot(&git, &root, 10).unwrap().changes.unwrap().staged, 0);
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "changed\n", "unstaging keeps the file");
}

#[test]
fn many_files_at_once() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let names: Vec<String> = (0..3000).map(|i| format!("dir/file number {i}.txt")).collect();
    for name in &names {
        write(&root.join(name), "x");
    }
    stage(&git, &root, &names).unwrap();
    assert_eq!(snapshot(&git, &root, 0).unwrap().changes.unwrap().staged, 3000);
}

#[test]
fn discard_keeps_staged_changes_and_other_files() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "staged\n");
    sandbox.sh(&root, &["add", "README.md"]);
    write(&root.join("README.md"), "staged\nand unstaged\n");
    write(&root.join("junk.tmp"), "junk");
    write(&root.join("keep.tmp"), "keep");

    discard(&git, &root, &["README.md".into(), "junk.tmp".into()]).unwrap();
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "staged\n", "back to the staged content");
    assert!(!root.join("junk.tmp").exists());
    assert!(root.join("keep.tmp").exists(), "files not listed are kept");
    assert!(status(&sandbox, &root).contains("M  README.md"));
}

#[test]
fn discard_refuses_conflicts() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["checkout", "-q", "-b", "other"]);
    write(&root.join("README.md"), "other\n");
    sandbox.sh(&root, &["commit", "-qam", "other"]);
    sandbox.sh(&root, &["checkout", "-q", "main"]);
    write(&root.join("README.md"), "main\n");
    sandbox.sh(&root, &["commit", "-qam", "main"]);
    let _ = git.run_with(&root, ["merge", "other"], gitmamoru_core::git::RunOptions::write());
    let before = fs::read_to_string(root.join("README.md")).unwrap();
    assert!(discard(&git, &root, &["README.md".into()]).is_err());
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), before);
}

#[test]
fn commit_amend_and_messages() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("a.txt"), "a\n");
    stage(&git, &root, &["a.txt".into()]).unwrap();
    let result = commit(&git, &root, "feat: ünïcode subject\n\nBody line 1\nBody line 2\n", false, false).unwrap();
    assert_eq!(last_message(&git, &root).unwrap().unwrap(), "feat: ünïcode subject\n\nBody line 1\nBody line 2");
    assert_eq!(result.oid, sandbox.sh(&root, &["rev-parse", "HEAD"]).trim());

    let count = || sandbox.sh(&root, &["rev-list", "--count", "HEAD"]).trim().to_owned();
    let before = count();
    commit(&git, &root, "feat: reworded", true, false).unwrap();
    assert_eq!(count(), before, "amend replaces the last commit");
    assert_eq!(last_message(&git, &root).unwrap().unwrap(), "feat: reworded");

    assert!(commit(&git, &root, "  \n", false, false).is_err());
    let nothing = AppError::from(commit(&git, &root, "nothing staged", false, false).unwrap_err());
    assert_eq!(nothing.code, ErrorCode::GitFailed);
    assert!(nothing.detail.unwrap().contains("nothing to commit"), "the stdout message is reported");
}

#[test]
fn hooks_run_and_their_output_is_reported() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let hook = root.join(".git/hooks/pre-commit");
    write(&hook, "#!/bin/sh\necho 'lint: 2 problems' >&2\nexit 1\n");
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    write(&root.join("a.txt"), "a\n");
    stage(&git, &root, &["a.txt".into()]).unwrap();
    let err = AppError::from(commit(&git, &root, "blocked", false, false).unwrap_err());
    assert!(err.detail.unwrap().contains("lint: 2 problems"));
    // Skipping the hooks commits anyway.
    commit(&git, &root, "skipped hooks", false, true).unwrap();
    sandbox.sh(&root, &["reset", "-q", "--soft", "HEAD~1"]);

    write(&hook, "#!/bin/sh\necho 'lint: fine' >&2\n");
    let ok = commit(&git, &root, "allowed", false, false).unwrap();
    assert!(ok.output.contains("lint: fine"), "{}", ok.output);
}

#[test]
fn missing_identity_is_recognised() {
    let sandbox = Sandbox::new();
    let root = sandbox.repo("r");
    // A runner without the author environment of the sandbox.
    let git = gitmamoru_core::git::Git::new(gitmamoru_core::git::detect::locate(None).unwrap())
        .with_env("HOME", sandbox.home())
        .with_env("GIT_CONFIG_GLOBAL", sandbox.home().join(".gitconfig"))
        .with_env("GIT_CONFIG_NOSYSTEM", "1")
        .with_env("EMAIL", "")
        .with_env("GIT_AUTHOR_NAME", "")
        .with_env("GIT_COMMITTER_NAME", "");
    write(&root.join("a.txt"), "a\n");
    stage(&git, &root, &["a.txt".into()]).unwrap();
    let err = AppError::from(commit(&git, &root, "who am I", false, false).unwrap_err());
    assert_eq!(err.code, ErrorCode::IdentityMissing, "{err:?}");
    assert!(staging::can_amend(&gitmamoru_core::git::status::Head::Detached { oid: "x".into() }));
}
