mod common;

use std::fs;

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::repository::{self, Operation, inspect, snapshot};
use gitmamoru_core::git::status::{ChangeKind, Head};
use gitmamoru_core::git::{GitError, config, init, remotes};

fn code(err: GitError) -> ErrorCode {
    AppError::from(err).code
}

#[test]
fn opens_from_a_subdirectory_and_reports_the_root() {
    let sandbox = Sandbox::new();
    let root = sandbox.repo("project");
    fs::create_dir_all(root.join("src/deep")).unwrap();
    let info = inspect(&sandbox.git(), &root.join("src/deep")).unwrap();
    assert_eq!(info.root, fs::canonicalize(&root).unwrap().to_str().unwrap());
    assert_eq!(info.name, "project");
    assert!(!info.is_bare && !info.is_shallow && !info.is_linked_worktree);
    assert_eq!(info.operation, None);
}

#[test]
fn rejects_invalid_paths() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let plain = sandbox.path("plain");
    fs::create_dir(&plain).unwrap();
    assert_eq!(code(inspect(&git, &plain).unwrap_err()), ErrorCode::NotARepository);
    assert_eq!(code(inspect(&git, &sandbox.path("missing")).unwrap_err()), ErrorCode::NotFound);
    assert_eq!(code(inspect(&git, std::path::Path::new("relative")).unwrap_err()), ErrorCode::InvalidInput);
    let file = sandbox.path("file.txt");
    write(&file, "x");
    assert_eq!(code(inspect(&git, &file).unwrap_err()), ErrorCode::InvalidInput);
    let root = sandbox.repo("r");
    assert_eq!(code(inspect(&git, &root.join(".git/refs")).unwrap_err()), ErrorCode::InsideGitDir);
    // The .git folder itself opens its repository.
    let info = inspect(&git, &root.join(".git")).unwrap();
    assert_eq!(info.root, fs::canonicalize(&root).unwrap().to_str().unwrap());
}

#[test]
fn snapshot_of_a_working_tree() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "changed\n");
    write(&root.join("staged.txt"), "s\n");
    sandbox.sh(&root, &["add", "staged.txt"]);
    write(&root.join("new dir/untracked ü.txt"), "u\n");

    let snap = snapshot(&git, &root, 100).unwrap();
    assert!(matches!(&snap.head, Head::Branch { name, .. } if name == "main"));
    assert_eq!(snap.upstream, None);
    let changes = snap.changes.unwrap();
    assert_eq!((changes.total, changes.staged, changes.unstaged, changes.untracked), (3, 1, 1, 1));
    assert!(changes.entries.iter().any(|e| e.path == "new dir/untracked ü.txt" && e.untracked));
    assert!(changes.entries.iter().any(|e| e.path == "staged.txt" && e.index == Some(ChangeKind::Added)));
    let commit = snap.last_commit.unwrap();
    assert_eq!(commit.subject, "Initial commit");
    assert_eq!(commit.author, "Test");
    assert!(commit.oid.starts_with(&commit.short_oid));

    let counts_only = snapshot(&git, &root, 0).unwrap().changes.unwrap();
    assert!(counts_only.entries.is_empty());
    assert_eq!(counts_only.total, 3);
}

#[test]
fn detects_rename_detached_and_unborn_heads() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["mv", "README.md", "READ ME.md"]);
    let changes = snapshot(&git, &root, 10).unwrap().changes.unwrap();
    assert_eq!(changes.entries[0].orig_path.as_deref(), Some("README.md"));
    assert_eq!(changes.entries[0].index, Some(ChangeKind::Renamed));
    sandbox.sh(&root, &["commit", "-q", "-m", "rename"]);

    sandbox.sh(&root, &["checkout", "-q", "--detach", "HEAD~1"]);
    assert!(matches!(snapshot(&git, &root, 10).unwrap().head, Head::Detached { .. }));

    let empty = sandbox.path("empty");
    init::init(&git, &empty, Some("trunk")).unwrap();
    let snap = snapshot(&git, &empty, 10).unwrap();
    assert_eq!(snap.head, Head::Unborn { name: "trunk".into() });
    assert_eq!(snap.last_commit, None);
}

#[test]
fn bare_shallow_and_linked_worktree() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("origin");
    write(&root.join("b.txt"), "b\n");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-q", "-m", "second"]);

    let bare = sandbox.path("bare.git");
    sandbox.sh(sandbox.dir.path(), &["clone", "-q", "--bare", root.to_str().unwrap(), bare.to_str().unwrap()]);
    let snap = snapshot(&git, &bare, 10).unwrap();
    assert!(snap.info.is_bare);
    assert_eq!(snap.changes, None);
    assert!(matches!(&snap.head, Head::Branch { name, .. } if name == "main"));
    assert_eq!(snap.last_commit.unwrap().subject, "second");

    let shallow = sandbox.path("shallow");
    let url = format!("file://{}", root.display());
    sandbox.sh(sandbox.dir.path(), &["clone", "-q", "--depth", "1", &url, shallow.to_str().unwrap()]);
    let snap = snapshot(&git, &shallow, 10).unwrap();
    assert!(snap.info.is_shallow);
    let upstream = snap.upstream.unwrap();
    assert_eq!((upstream.name.as_str(), upstream.ahead, upstream.behind, upstream.gone), ("origin/main", 0, 0, false));

    let linked = sandbox.path("linked");
    sandbox.sh(&root, &["worktree", "add", "-q", "-b", "side", linked.to_str().unwrap()]);
    let info = inspect(&git, &linked).unwrap();
    assert!(info.is_linked_worktree);
    assert_ne!(info.git_dir, info.common_dir);
}

#[test]
fn detects_merge_and_rebase_in_progress() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["checkout", "-q", "-b", "other"]);
    write(&root.join("README.md"), "other\n");
    sandbox.sh(&root, &["commit", "-qam", "other"]);
    sandbox.sh(&root, &["checkout", "-q", "main"]);
    write(&root.join("README.md"), "main\n");
    sandbox.sh(&root, &["commit", "-qam", "main"]);

    let merge = sandbox.git().run_with(&root, ["merge", "other"], gitmamoru_core::git::RunOptions::write());
    assert!(merge.is_err(), "the merge must conflict");
    let snap = snapshot(&git, &root, 10).unwrap();
    assert_eq!(snap.info.operation, Some(Operation::Merge));
    let changes = snap.changes.unwrap();
    assert_eq!(changes.conflicted, 1);
    assert_eq!(changes.entries[0].conflict.as_deref(), Some("UU"));
    sandbox.sh(&root, &["merge", "--abort"]);

    let rebase = sandbox.git().run_with(&root, ["rebase", "other"], gitmamoru_core::git::RunOptions::write());
    assert!(rebase.is_err(), "the rebase must conflict");
    match inspect(&git, &root).unwrap().operation {
        Some(Operation::Rebase { step: Some(1), total: Some(1), branch, .. }) => {
            assert_eq!(branch.as_deref(), Some("main"), "the rebased branch, not HEAD");
        }
        other => panic!("unexpected {other:?}"),
    }
}

#[test]
fn submodules_and_lfs_are_detected() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join(".gitmodules"), "[submodule \"x\"]\n\tpath = x\n\turl = ../x\n");
    write(&root.join(".gitattributes"), "*.bin filter=lfs diff=lfs merge=lfs -text\n");
    let info = inspect(&git, &root).unwrap();
    assert!(info.has_submodules);
    assert!(info.uses_lfs);
}

#[test]
fn init_refuses_existing_repositories_and_bad_branch_names() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    assert_eq!(code(init::init(&git, &root, None).unwrap_err()), ErrorCode::AlreadyExists);
    assert_eq!(code(init::init(&git, &sandbox.path("x"), Some("bad..name")).unwrap_err()), ErrorCode::InvalidInput);
    assert_eq!(code(init::init(&git, &sandbox.path("x"), Some("-f")).unwrap_err()), ErrorCode::InvalidInput);
    assert!(!sandbox.path("x").exists());
    assert_eq!(code(init::init(&git, &sandbox.path("no/parent"), None).unwrap_err()), ErrorCode::NotFound);

    // Existing files are kept.
    let existing = sandbox.path("existing");
    write(&existing.join("keep.txt"), "keep\n");
    init::init(&git, &existing, None).unwrap();
    assert_eq!(fs::read_to_string(existing.join("keep.txt")).unwrap(), "keep\n");
    assert!(existing.join(".git").is_dir());
}

#[test]
fn remotes_and_configuration() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    assert!(remotes::list(&git, &root).unwrap().is_empty());
    sandbox.sh(&root, &["remote", "add", "origin", "https://user:s3cret@example.org/r.git"]);
    sandbox.sh(&root, &["remote", "add", "my.fork", "git@example.org:me/r.git"]);
    let listed = remotes::list(&git, &root).unwrap();
    assert_eq!(listed.len(), 2);
    assert_eq!(listed[0].fetch_url.as_deref(), Some("https://user:***@example.org/r.git"));
    assert_eq!(listed[1].name, "my.fork");

    let entries = config::list(&git, &root).unwrap();
    assert!(entries.iter().all(|e| !e.value.as_deref().unwrap_or("").contains("s3cret")));
    assert!(entries.iter().any(|e| e.key == "core.bare" && e.scope == "local"));
}

#[test]
fn identity_in_local_and_global_scope() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let identity = |git: &gitmamoru_core::git::Git| config::identity_from(&config::list(git, &root).unwrap());

    assert_eq!(config::global_identity(&git).unwrap(), config::Identity::default());
    config::set_identity(&git, config::Scope::Global, &root, "Global Name", "global@example.org").unwrap();
    config::set_identity(&git, config::Scope::Local, &root, "Local Name", "").unwrap();
    let effective = identity(&git);
    assert_eq!(effective.name.as_ref().unwrap().value, "Local Name");
    assert_eq!(effective.name.unwrap().scope, "local");
    assert_eq!(effective.email.unwrap().scope, "global");
    assert_eq!(config::global_identity(&git).unwrap().name.unwrap().value, "Global Name");
    // The global file is the sandbox's, never the developer's.
    assert!(fs::read_to_string(sandbox.home().join(".gitconfig")).unwrap().contains("Global Name"));

    config::set_identity(&git, config::Scope::Local, &root, "", "").unwrap();
    assert_eq!(identity(&git).name.unwrap().scope, "global");
    assert!(config::set_identity(&git, config::Scope::Local, &root, "A\nB", "").is_err());
}

#[test]
fn summary_counts_each_file_once_and_can_skip_the_working_tree() {
    let sandbox = Sandbox::new();
    let repo = sandbox.path("repo");
    std::fs::create_dir(&repo).unwrap();
    sandbox.sh(&repo, &["init", "-q", "-b", "main"]);
    for name in ["a", "b", "c"] {
        std::fs::write(repo.join(name), name).unwrap();
    }
    sandbox.sh(&repo, &["add", "."]);
    sandbox.sh(&repo, &["commit", "-qm", "one"]);
    std::fs::write(repo.join("a"), "staged").unwrap();
    sandbox.sh(&repo, &["add", "a"]);
    std::fs::write(repo.join("a"), "and changed again").unwrap();
    std::fs::remove_file(repo.join("b")).unwrap();
    std::fs::write(repo.join("new"), "n").unwrap();
    let git = sandbox.git();
    let summary = repository::summary(&git, &repo, true).unwrap();
    let changes = summary.changes.unwrap();
    assert_eq!((changes.modified, changes.added, changes.deleted, changes.total), (1, 1, 1, 3));
    assert!(changes.entries.is_empty());
    let quick = repository::summary(&git, &repo, false).unwrap();
    assert_eq!(quick.changes, None);
    assert_eq!(quick.head, summary.head);
}

#[test]
fn a_commit_in_another_encoding_does_not_keep_the_repository_closed() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    // Git converts new messages; old and imported commits are as they are.
    let object = root.join("object");
    let raw = sandbox.sh(&root, &["cat-file", "commit", "HEAD"]);
    let header = raw.split("\n\n").next().unwrap();
    std::fs::write(&object, [header.as_bytes(), b"\n\nCorrig\xE9\n"].concat()).unwrap();
    let oid = sandbox.sh(&root, &["hash-object", "-t", "commit", "-w", object.to_str().unwrap()]);
    sandbox.sh(&root, &["reset", "-q", "--soft", oid.trim()]);
    let commit = gitmamoru_core::git::repository::snapshot(&git, &root, 10).unwrap().last_commit.unwrap();
    assert_eq!(commit.subject, "Corrig\u{FFFD}");
}

#[test]
fn the_stamp_tells_when_a_changed_file_changes_again() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("repo");
    std::fs::write(root.join("new.txt"), "one").unwrap();
    let read = || snapshot(&git, &root, 10).unwrap().changes.unwrap();
    let first = read();
    assert_eq!(read(), first);
    std::fs::write(root.join("new.txt"), "three").unwrap();
    let second = read();
    assert_eq!(second.entries, first.entries);
    assert_ne!(second.stamp, first.stamp);
    // Another content is staged while the entry and the file stay the same.
    sandbox.sh(&root, &["add", "new.txt"]);
    std::fs::write(root.join("new.txt"), "four!").unwrap();
    let staged = read();
    let oid = sandbox.sh(&root, &["hash-object", "-w", "--stdin"]);
    sandbox.sh(&root, &["update-index", "--cacheinfo", &format!("100644,{},new.txt", oid.trim())]);
    let other = read();
    assert_eq!(other.entries, staged.entries);
    assert_ne!(other.stamp, staged.stamp);
}
