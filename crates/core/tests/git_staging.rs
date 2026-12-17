mod common;

use std::fs;
use std::os::unix::fs::PermissionsExt;

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::repository::snapshot;
use gitmamoru_core::git::staging::{self, commit, discard, last_message, stage, stage_all, unstage, unstage_all};
use gitmamoru_core::git::status::{ChangeKind, read};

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

/// A repository with three files moved to another folder without telling Git:
/// one as it was, one edited, one on its own in a new place; and a new file.
fn moved(sandbox: &Sandbox) -> std::path::PathBuf {
    let root = sandbox.path("moved");
    std::fs::create_dir_all(root.join("old")).unwrap();
    sandbox.sh(&root, &["init", "-q", "-b", "main"]);
    for name in ["same", "edited", "odd * name"] {
        let text: String = (0..40).map(|n| format!("{name} {n}\n")).collect();
        std::fs::write(root.join("old").join(name), text).unwrap();
    }
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "one"]);
    std::fs::rename(root.join("old"), root.join("new")).unwrap();
    let edited = root.join("new/edited");
    let text = std::fs::read_to_string(&edited).unwrap();
    std::fs::write(&edited, text + "added\n").unwrap();
    std::fs::write(root.join("new/unrelated"), "nothing like the others\n").unwrap();
    root
}

fn short(git: &gitmamoru_core::git::Git, root: &std::path::Path) -> Vec<String> {
    read(git, root, 100)
        .unwrap()
        .changes
        .entries
        .iter()
        .map(|e| {
            let kind = |k: Option<ChangeKind>| k.map_or("-".to_owned(), |k| format!("{k:?}"));
            let from = e.orig_path.as_deref().map(|p| format!("{p} > ")).unwrap_or_default();
            let mark = if e.untracked { "new".to_owned() } else { format!("{}/{}", kind(e.index), kind(e.worktree)) };
            format!("{mark} {from}{}", e.path)
        })
        .collect()
}

#[test]
fn files_moved_without_git_are_renames_at_once() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = moved(&sandbox);
    let index = std::fs::read(root.join(".git/index")).unwrap();
    let expected = [
        "-/Renamed old/edited > new/edited",
        "-/Renamed old/odd * name > new/odd * name",
        "-/Renamed old/same > new/same",
        "new new/unrelated",
    ];
    assert_eq!(short(&git, &root), expected);
    assert_eq!(std::fs::read(root.join(".git/index")).unwrap(), index, "the index is not touched");
    let changes = read(&git, &root, 1).unwrap().changes;
    assert_eq!((changes.total, changes.unstaged, changes.untracked, changes.entries.len()), (4, 3, 1, 1));

    // Staged and taken back with both names, the move stays whole.
    let names = ["new/same".to_owned(), "old/same".to_owned()];
    stage(&git, &root, &names).unwrap();
    assert!(short(&git, &root).contains(&"Renamed/- old/same > new/same".to_owned()));
    unstage(&git, &root, &names).unwrap();
    assert_eq!(short(&git, &root), expected);

    // Git's own setting turns it off.
    sandbox.sh(&root, &["config", "status.renames", "false"]);
    assert_eq!(short(&git, &root).len(), 7);
}

#[test]
fn discarding_a_move_brings_the_file_back() {
    for announced in [false, true] {
        let sandbox = Sandbox::new();
        let git = sandbox.git();
        let root = moved(&sandbox);
        if announced {
            // As other programs do: the new files are known to the index, without content.
            sandbox.sh(&root, &["add", "-N", "new"]);
        }
        discard(&git, &root, &["new/edited".into(), "old/edited".into(), "new/unrelated".into()]).unwrap();
        assert!(!root.join("new/edited").exists() && !root.join("new/unrelated").exists());
        assert!(std::fs::read_to_string(root.join("old/edited")).unwrap().ends_with("edited 39\n"));
        assert_eq!(
            short(&git, &root),
            ["-/Renamed old/odd * name > new/odd * name", "-/Renamed old/same > new/same"],
            "announced: {announced}"
        );
    }
}

#[test]
fn diffs_and_stashes_of_moved_files_are_whole() {
    use gitmamoru_core::git::diff::{DiffRequest, DiffSource, file_diff};
    use gitmamoru_core::git::stash::{self, StashRequest};
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = moved(&sandbox);
    let diff = |name: &str, source: DiffSource| {
        let request = DiffRequest {
            path: format!("new/{name}"),
            old_path: Some(format!("old/{name}")),
            source,
            context: 3,
            ignore_whitespace: false,
            force: false,
        };
        file_diff(&git, &root, &request).unwrap()
    };
    let shown = |name: &str, source: DiffSource| {
        let d = diff(name, source);
        assert!(!d.partial && !d.new_file);
        (
            d.old_path.unwrap(),
            d.hunks.iter().flat_map(|h| &h.lines).filter(|l| l.text == "added").count(),
            d.hunks.len(),
        )
    };
    assert_eq!(shown("edited", DiffSource::Unstaged), ("old/edited".into(), 1, 1));
    assert_eq!(shown("same", DiffSource::Unstaged), ("old/same".into(), 0, 0));
    let names = ["new/edited".to_owned(), "old/edited".to_owned()];
    stage(&git, &root, &names).unwrap();
    assert_eq!(shown("edited", DiffSource::Staged), ("old/edited".into(), 1, 1));

    // Only this file goes into the stash, and comes back.
    let request = StashRequest { message: None, include_untracked: true, paths: names.to_vec() };
    stash::push(&git, &root, &request).unwrap();
    assert!(root.join("old/edited").exists() && !root.join("new/edited").exists());
    assert_eq!(short(&git, &root).len(), 3);
    sandbox.sh(&root, &["stash", "pop", "-q"]);
    let after = short(&git, &root);
    assert!(after.contains(&"-/Renamed old/edited > new/edited".to_owned()), "{after:?}");
}
