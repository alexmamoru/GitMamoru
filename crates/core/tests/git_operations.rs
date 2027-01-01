mod common;

use std::fs;
use std::path::Path;

use common::{Sandbox, write};
use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::git::GitError;
use gitmamoru_core::git::RunOptions;
use gitmamoru_core::git::conflicts::{self, Side};
use gitmamoru_core::git::operations::{self, MergeMode, ResetMode, Step};
use gitmamoru_core::git::repository::{Operation, inspect};
use gitmamoru_core::git::reword;

fn rev(sandbox: &Sandbox, root: &Path, what: &str) -> String {
    sandbox.sh(root, &["rev-parse", what]).trim().to_owned()
}

/// `main` and `topic` both change README.md, so merging them conflicts.
fn diverged(sandbox: &Sandbox) -> std::path::PathBuf {
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-q", "-c", "topic"]);
    write(&root.join("README.md"), "topic\n");
    write(&root.join("topic.txt"), "only on topic\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "topic change"]);
    sandbox.sh(&root, &["switch", "-q", "-"]);
    write(&root.join("README.md"), "main\n");
    sandbox.sh(&root, &["commit", "-qam", "main change"]);
    root
}

#[test]
fn merge_conflict_resolved_by_taking_a_side_then_continued() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = diverged(&sandbox);

    let error = AppError::from(operations::merge(&git, &root, "refs/heads/topic", MergeMode::FastForward).unwrap_err());
    assert_eq!(error.code, ErrorCode::Conflict);
    assert_eq!(inspect(&git, &root).unwrap().operation, Some(Operation::Merge));

    assert_eq!(
        operations::prepared_message(&git, &root).unwrap().unwrap().lines().next(),
        Some("Merge branch 'topic'")
    );
    let versions = conflicts::versions(&git, &root, "README.md").unwrap();
    assert_eq!(versions.ours.as_deref(), Some("main\n"));
    assert_eq!(versions.theirs.as_deref(), Some("topic\n"));
    assert!(versions.base.is_some());
    assert!(versions.merged.as_deref().unwrap().contains("<<<<<<< "));
    // The ancestor's lines of each conflict, for the view (between ||||||| and =======).
    let with_base = versions.merged_base.as_deref().unwrap();
    assert!(with_base.contains("||||||| base\n"), "{with_base}");
    assert!(with_base.contains("main\n") && with_base.contains("topic\n"));

    // Continuing with an unresolved file is refused.
    assert!(operations::step(&git, &root, Step::Continue).is_err());

    conflicts::take(&git, &root, "README.md", Side::Theirs).unwrap();
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "topic\n");
    operations::step(&git, &root, Step::Continue).unwrap();
    assert_eq!(inspect(&git, &root).unwrap().operation, None);
    assert_eq!(sandbox.sh(&root, &["rev-list", "--count", "--merges", "HEAD"]).trim(), "1");
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%s"]).trim(), "Merge branch 'topic'");
}

#[test]
fn a_conflict_resolved_by_editing_and_an_aborted_rebase() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = diverged(&sandbox);
    let before = rev(&sandbox, &root, "HEAD");

    assert!(operations::merge(&git, &root, "refs/heads/topic", MergeMode::NoFastForward).is_err());
    conflicts::save(&git, &root, "README.md", "both\n").unwrap();
    operations::step(&git, &root, Step::Continue).unwrap();
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "both\n");

    // A rebase that conflicts, then aborted: back where it started.
    sandbox.sh(&root, &["reset", "-q", "--hard", &before]);
    assert!(operations::rebase(&git, &root, "refs/heads/topic").is_err());
    assert!(matches!(inspect(&git, &root).unwrap().operation, Some(Operation::Rebase { .. })));
    operations::step(&git, &root, Step::Abort).unwrap();
    assert_eq!(inspect(&git, &root).unwrap().operation, None);
    assert_eq!(rev(&sandbox, &root, "HEAD"), before);
}

#[test]
fn cherry_pick_revert_and_reset() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let start = rev(&sandbox, &root, "HEAD");
    sandbox.sh(&root, &["switch", "-q", "-c", "topic"]);
    write(&root.join("picked.txt"), "picked\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "pick me"]);
    let picked = rev(&sandbox, &root, "HEAD");
    sandbox.sh(&root, &["switch", "-q", "-"]);

    operations::cherry_pick(&git, &root, &picked, false, true).unwrap();
    assert!(root.join("picked.txt").exists());
    let after_pick = rev(&sandbox, &root, "HEAD");

    operations::revert(&git, &root, &after_pick, false).unwrap();
    assert!(!root.join("picked.txt").exists());

    // Soft keeps the changes staged, mixed keeps them in the working tree, hard drops them.
    operations::reset(&git, &root, &after_pick, ResetMode::Hard).unwrap();
    operations::reset(&git, &root, &start, ResetMode::Soft).unwrap();
    assert!(sandbox.sh(&root, &["status", "--porcelain"]).contains("A  picked.txt"));
    operations::reset(&git, &root, &start, ResetMode::Mixed).unwrap();
    assert!(sandbox.sh(&root, &["status", "--porcelain"]).contains("?? picked.txt"));
    operations::reset(&git, &root, &start, ResetMode::Hard).unwrap();
    assert!(root.join("picked.txt").exists(), "hard reset keeps untracked files");
    assert_eq!(rev(&sandbox, &root, "HEAD"), start);

    assert!(operations::reset(&git, &root, "--hard", ResetMode::Soft).is_err());
    assert!(operations::merge(&git, &root, "-x", MergeMode::FastForward).is_err());
}

#[test]
fn a_patch_of_one_commit() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "patched\n");
    sandbox.sh(&root, &["commit", "-qam", "patch me"]);
    let oid = rev(&sandbox, &root, "HEAD");
    let patch = String::from_utf8(operations::format_patch(&git, &root, &oid).unwrap()).unwrap();
    assert!(patch.contains("Subject: [PATCH] patch me"));
    assert!(patch.contains("+patched"));
    assert!(operations::format_patch(&git, &root, "--all").is_err());
}

#[test]
fn merge_and_rebase_keep_local_changes() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-q", "-c", "topic"]);
    write(&root.join("topic.txt"), "topic\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "topic"]);
    sandbox.sh(&root, &["switch", "-q", "-"]);
    write(&root.join("other.txt"), "main\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "main"]);

    // An unstaged change in a tracked file, and a staged one.
    write(&root.join("README.md"), "work in progress\n");
    assert!(!operations::rebase(&git, &root, "refs/heads/topic").unwrap());
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "work in progress\n");
    assert!(root.join("topic.txt").exists());

    sandbox.sh(&root, &["switch", "-q", "topic"]);
    write(&root.join("README.md"), "still working\n");
    assert!(!operations::merge(&git, &root, "refs/heads/main", MergeMode::FastForward).unwrap());
    assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "still working\n");
    assert!(sandbox.sh(&root, &["stash", "list"]).trim().is_empty(), "the auto stash is applied and dropped");
}

#[test]
fn reword_the_last_and_an_older_commit() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("b.txt"), "b\n");
    sandbox.sh(&root, &["add", "b.txt"]);
    sandbox.sh(&root, &["commit", "-qm", "second"]);
    write(&root.join("c.txt"), "c\n");
    sandbox.sh(&root, &["add", "c.txt"]);
    sandbox.sh(&root, &["commit", "-qm", "third"]);
    // A staged change must not slip into the amended commit.
    write(&root.join("staged.txt"), "s\n");
    sandbox.sh(&root, &["add", "staged.txt"]);

    let head = rev(&sandbox, &root, "HEAD");
    reword::reword(&git, &root, &head, "third, reworded\n\nwith a body").unwrap();
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%s"]).trim(), "third, reworded");
    assert!(!sandbox.sh(&root, &["show", "--stat", "HEAD"]).contains("staged.txt"));

    let second = rev(&sandbox, &root, "HEAD~1");
    reword::reword(&git, &root, &second, "second, reworded").unwrap();
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%s", "HEAD~1"]).trim(), "second, reworded");
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%s"]).trim(), "third, reworded");
    assert!(sandbox.sh(&root, &["status", "--porcelain"]).contains("A  staged.txt"), "the staged change is kept");
    assert_eq!(inspect(&git, &root).unwrap().operation, None);

    let initial = rev(&sandbox, &root, "HEAD~2");
    reword::reword(&git, &root, &initial, "root, reworded").unwrap();
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%s", "HEAD~2"]).trim(), "root, reworded");
    assert!(reword::reword(&git, &root, &initial, "  ").is_err());
}

#[test]
fn removes_only_untracked_orig_files() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("a.txt.orig"), "backup\n");
    write(&root.join("dir/b.php.orig"), "backup\n");
    write(&root.join("tracked.orig"), "kept\n");
    write(&root.join("note.txt"), "kept\n");
    sandbox.sh(&root, &["add", "tracked.orig"]);
    sandbox.sh(&root, &["commit", "-qm", "tracked orig"]);
    let mut removed = operations::remove_orig_files(&git, &root).unwrap();
    removed.sort();
    assert_eq!(removed, ["a.txt.orig", "dir/b.php.orig"]);
    assert!(root.join("tracked.orig").exists());
    assert!(root.join("note.txt").exists());
}

#[test]
fn patch_of_file_changes_applies_elsewhere() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "changed\n");
    write(&root.join("new file.txt"), "new\n");
    let patch = operations::files_patch(&git, &root, &["README.md".into(), "new file.txt".into()], false).unwrap();
    let text = String::from_utf8(patch.clone()).unwrap();
    assert!(text.contains("+changed") && text.contains("+new"));
    assert!(operations::files_patch(&git, &root, &["README.md".into()], true).is_err(), "nothing staged");

    // The patch applies to a clean copy.
    let copy = sandbox.repo("copy");
    std::fs::write(sandbox.path("p.patch"), &patch).unwrap();
    sandbox.sh(&copy, &["apply", sandbox.path("p.patch").to_str().unwrap()]);
    assert_eq!(fs::read_to_string(copy.join("README.md")).unwrap(), "changed\n");
    assert_eq!(fs::read_to_string(copy.join("new file.txt")).unwrap(), "new\n");
}

#[test]
fn cherry_pick_and_revert_keep_local_changes_of_the_same_file() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let lines: String = (1..=30).map(|n| format!("line {n}\n")).collect();
    write(&root.join("lock.txt"), &lines);
    sandbox.sh(&root, &["add", "lock.txt"]);
    sandbox.sh(&root, &["commit", "-qm", "lock"]);
    // Another branch changes the top of the file.
    sandbox.sh(&root, &["switch", "-q", "-c", "other"]);
    write(&root.join("lock.txt"), &lines.replace("line 1\n", "line 1 changed\n"));
    sandbox.sh(&root, &["commit", "-qam", "top"]);
    let picked = rev(&sandbox, &root, "HEAD");
    sandbox.sh(&root, &["switch", "-q", "main"]);
    // Local, uncommitted change at the bottom of the same file: plain
    // cherry-pick refuses ("would be overwritten").
    let local = lines.replace("line 30\n", "line 30 local\n");
    write(&root.join("lock.txt"), &local);

    let kept = operations::cherry_pick(&git, &root, &picked, false, true).unwrap();
    assert!(!kept);
    let text = fs::read_to_string(root.join("lock.txt")).unwrap();
    assert!(text.contains("line 1 changed") && text.contains("line 30 local"), "{text}");
    assert!(sandbox.sh(&root, &["stash", "list"]).is_empty(), "the stash was put back");

    let kept = operations::revert(&git, &root, &rev(&sandbox, &root, "HEAD"), false).unwrap();
    assert!(!kept);
    let text = fs::read_to_string(root.join("lock.txt")).unwrap();
    assert!(!text.contains("line 1 changed") && text.contains("line 30 local"), "{text}");
}

#[test]
fn a_conflicting_cherry_pick_puts_local_changes_back_after_abort() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-q", "-c", "other"]);
    write(&root.join("README.md"), "theirs\n");
    sandbox.sh(&root, &["commit", "-qam", "theirs"]);
    let picked = rev(&sandbox, &root, "HEAD");
    sandbox.sh(&root, &["switch", "-q", "main"]);
    write(&root.join("README.md"), "ours\n");
    sandbox.sh(&root, &["commit", "-qam", "ours"]);
    write(&root.join("other.txt"), "x\n");
    sandbox.sh(&root, &["add", "other.txt"]);

    assert!(operations::cherry_pick(&git, &root, &picked, false, true).is_err());
    assert_eq!(inspect(&git, &root).unwrap().operation, Some(Operation::CherryPick));
    assert!(!root.join("other.txt").exists(), "stashed while the conflict waits");
    let kept = operations::step(&git, &root, Step::Abort).unwrap();
    assert!(!kept);
    assert!(root.join("other.txt").exists(), "back after Abort");
    assert!(sandbox.sh(&root, &["stash", "list"]).is_empty());
}

#[test]
fn reword_impact_counts_the_commits_to_rewrite() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let first = rev(&sandbox, &root, "HEAD");
    for n in ["a", "b", "c"] {
        write(&root.join(format!("{n}.txt")), n);
        sandbox.sh(&root, &["add", "."]);
        sandbox.sh(&root, &["commit", "-qm", n]);
    }
    let impact = reword::reword_impact(&git, &root, &first).unwrap();
    assert_eq!(impact.rebased, Some(3));
    assert!(!impact.published);
    let head = rev(&sandbox, &root, "HEAD");
    assert_eq!(reword::reword_impact(&git, &root, &head).unwrap().rebased, Some(0));
    sandbox.sh(&root, &["switch", "-q", "-c", "other", &first]);
    write(&root.join("o.txt"), "o");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "o"]);
    assert_eq!(reword::reword_impact(&git, &root, &head).unwrap().rebased, None, "not on this branch");
}

#[test]
fn cherry_pick_several_commits_oldest_first() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-q", "-c", "other"]);
    let mut picked = Vec::new();
    for n in ["one", "two", "three"] {
        write(&root.join(format!("{n}.txt")), n);
        sandbox.sh(&root, &["add", "."]);
        sandbox.sh(&root, &["commit", "-qm", n]);
        picked.push(rev(&sandbox, &root, "HEAD"));
    }
    sandbox.sh(&root, &["switch", "-q", "main"]);
    operations::cherry_pick_many(&git, &root, &[picked[0].clone(), picked[2].clone()], true).unwrap();
    let log = sandbox.sh(&root, &["log", "--format=%s", "-2"]);
    assert_eq!(log, "three\none\n");
    assert!(operations::cherry_pick_many(&git, &root, &[], true).is_err());
}

#[test]
fn cherry_pick_without_commit_leaves_unstaged_changes() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("shared.txt"), "one\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "shared"]);
    sandbox.sh(&root, &["switch", "-q", "-c", "topic"]);
    write(&root.join("shared.txt"), "one\ntwo\n");
    write(&root.join("new.txt"), "new\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "pick me"]);
    let picked = rev(&sandbox, &root, "HEAD");
    write(&root.join("other.txt"), "other\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "other"]);
    let other = rev(&sandbox, &root, "HEAD");
    sandbox.sh(&root, &["switch", "-q", "-"]);
    let head = rev(&sandbox, &root, "HEAD");
    // A local change of the user's, staged, stays staged.
    write(&root.join("README.md"), "mine\n");
    sandbox.sh(&root, &["add", "README.md"]);

    operations::cherry_pick(&git, &root, &picked, false, false).unwrap();
    assert_eq!(rev(&sandbox, &root, "HEAD"), head, "no commit");
    let status = sandbox.sh(&root, &["status", "--porcelain"]);
    assert!(status.contains(" M shared.txt"), "{status}");
    assert!(status.contains("?? new.txt"), "{status}");
    assert!(status.contains("M  README.md"), "{status}");
    assert_eq!(std::fs::read_to_string(root.join("README.md")).unwrap(), "mine\n");
    assert!(!root.join(".git/CHERRY_PICK_HEAD").exists());

    // Several at once, also without a commit.
    sandbox.sh(&root, &["reset", "-q", "--hard"]);
    sandbox.sh(&root, &["clean", "-fdq"]);
    operations::cherry_pick_many(&git, &root, &[picked, other], false).unwrap();
    assert_eq!(rev(&sandbox, &root, "HEAD"), head);
    let status = sandbox.sh(&root, &["status", "--porcelain"]);
    assert!(status.contains(" M shared.txt") && status.contains("?? other.txt"), "{status}");
    assert!(!root.join(".git/sequencer").exists());
}

#[test]
fn a_cherry_pick_of_a_message_that_starts_with_a_hash_continues_after_a_conflict() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-q", "-c", "other"]);
    write(&root.join("README.md"), "theirs\n");
    sandbox.sh(&root, &["commit", "-qam", "#1234 - theirs"]);
    let picked = rev(&sandbox, &root, "HEAD");
    sandbox.sh(&root, &["switch", "-q", "main"]);
    write(&root.join("README.md"), "ours\n");
    sandbox.sh(&root, &["commit", "-qam", "ours"]);

    assert!(operations::cherry_pick(&git, &root, &picked, false, true).is_err());
    assert_eq!(operations::prepared_message(&git, &root).unwrap().as_deref(), Some("#1234 - theirs"));
    write(&root.join("README.md"), "both\n");
    sandbox.sh(&root, &["add", "README.md"]);
    operations::step(&git, &root, Step::Continue).unwrap();
    assert_eq!(inspect(&git, &root).unwrap().operation, None);
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%B"]).trim(), "#1234 - theirs");
}

#[test]
fn a_rebase_started_elsewhere_continues_with_a_hash_message() {
    // Started with Git's own `#` comments: a message that is all `#` lines is
    // kept rather than refused as empty.
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-q", "-c", "topic"]);
    write(&root.join("README.md"), "topic\n");
    sandbox.sh(&root, &["commit", "-qam", "#1234 - topic"]);
    sandbox.sh(&root, &["switch", "-q", "main"]);
    write(&root.join("README.md"), "main\n");
    sandbox.sh(&root, &["commit", "-qam", "main change"]);
    sandbox.sh(&root, &["switch", "-q", "topic"]);
    git.run_with(&root, ["rebase", "main"], RunOptions::write().ok_codes(&[0, 1])).unwrap();
    assert!(matches!(inspect(&git, &root).unwrap().operation, Some(Operation::Rebase { .. })));
    write(&root.join("README.md"), "both\n");
    sandbox.sh(&root, &["add", "README.md"]);
    operations::step(&git, &root, Step::Continue).unwrap();
    assert_eq!(inspect(&git, &root).unwrap().operation, None);
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%B"]).trim(), "#1234 - topic");
}

#[test]
fn reword_an_older_commit_whatever_the_rebase_settings() {
    for (key, value) in
        [("rebase.abbreviateCommands", "true"), ("rebase.rebaseMerges", "true"), ("rebase.autoSquash", "true")]
    {
        let sandbox = Sandbox::new();
        let git = sandbox.git();
        let root = sandbox.repo("r");
        for name in ["second", "fixup! initial", "fourth"] {
            write(&root.join(name), name);
            sandbox.sh(&root, &["add", "."]);
            sandbox.sh(&root, &["commit", "-qm", name]);
        }
        sandbox.sh(&root, &["config", key, value]);
        let second = rev(&sandbox, &root, "HEAD~2");
        reword::reword(&git, &root, &second, "reworded").unwrap();
        let subjects = sandbox.sh(&root, &["log", "-3", "--format=%s"]);
        assert_eq!(subjects.lines().collect::<Vec<_>>(), ["fourth", "fixup! initial", "reworded"], "{key}");
    }
}

#[test]
fn a_cherry_pick_beside_a_moved_submodule_leaves_the_stashes_of_the_user() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let library = sandbox.repo("library");
    let allow = "protocol.file.allow=always";
    sandbox.sh(&root, &["-c", allow, "submodule", "--quiet", "add", library.to_str().unwrap(), "sub"]);
    sandbox.sh(&root, &["commit", "-qm", "submodule"]);
    sandbox.sh(&root, &["switch", "-qc", "topic"]);
    write(&root.join("t.txt"), "t");
    sandbox.sh(&root, &["add", "t.txt"]);
    sandbox.sh(&root, &["commit", "-qm", "topic"]);
    let topic = rev(&sandbox, &root, "HEAD");
    sandbox.sh(&root, &["switch", "-q", "main"]);
    write(&root.join("mine.txt"), "mine");
    sandbox.sh(&root, &["add", "mine.txt"]);
    sandbox.sh(&root, &["stash", "push", "-qm", "mine"]);
    let sub = root.join("sub");
    sandbox.sh(&sub, &["commit", "-q", "--allow-empty", "-m", "moved"]);
    assert!(sandbox.sh(&root, &["status", "--porcelain"]).contains(" M sub"));

    assert!(!operations::cherry_pick(&git, &root, &topic, false, true).unwrap());
    assert_eq!(sandbox.sh(&root, &["stash", "list"]).lines().count(), 1);
    assert!(!root.join("mine.txt").exists());
}

#[test]
fn rewording_keeps_merges_files_and_the_index() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let commit = |name: &str| {
        write(&root.join(name), name);
        sandbox.sh(&root, &["add", name]);
        sandbox.sh(&root, &["commit", "-qm", name]);
    };
    commit("second");
    sandbox.sh(&root, &["switch", "-qc", "side"]);
    commit("side");
    sandbox.sh(&root, &["switch", "-q", "main"]);
    commit("main");
    sandbox.sh(&root, &["merge", "-q", "--no-edit", "side"]);
    commit("last");
    sandbox.sh(&root, &["branch", "between", "HEAD~1"]);
    sandbox.sh(&root, &["config", "rebase.updateRefs", "true"]);
    write(&root.join("second"), "staged");
    sandbox.sh(&root, &["add", "second"]);
    write(&root.join("second"), "and more");
    write(&root.join("new"), "new");
    sandbox.sh(&root, &["add", "-N", "new"]);

    let state = || {
        let trees = sandbox.sh(&root, &["log", "--topo-order", "--format=%T %ad %an", "--date=raw"]);
        (trees, sandbox.sh(&root, &["status", "--porcelain"]), sandbox.sh(&root, &["diff", "--cached"]))
    };
    let before = state();
    for (commit, message) in [("HEAD~1", "the merge"), ("HEAD~3", "# the second"), ("HEAD~4", "the first")] {
        let oid = rev(&sandbox, &root, commit);
        reword::reword(&git, &root, &oid, message).unwrap();
        assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%B", commit]).trim(), message);
    }
    assert_eq!(state(), before);
    assert_eq!(rev(&sandbox, &root, "between"), rev(&sandbox, &root, "HEAD~1"));
    assert_eq!(rev(&sandbox, &root, "side"), rev(&sandbox, &root, "HEAD~1^2"));
    sandbox.sh(&root, &["fsck", "--strict"]);
}

#[cfg(unix)]
#[test]
fn rewording_an_older_commit_runs_the_message_hook() {
    use std::os::unix::fs::PermissionsExt;
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let first = rev(&sandbox, &root, "HEAD");
    sandbox.sh(&root, &["commit", "-q", "--allow-empty", "-m", "second"]);
    let head = rev(&sandbox, &root, "HEAD");
    let hook = root.join(".git/hooks/commit-msg");
    write(&hook, "#!/bin/sh\ngrep -q bad \"$1\" && { echo 'not this one' >&2; exit 1; }\necho 'Change: 1' >> \"$1\"\n");
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    let refused = reword::reword(&git, &root, &first, "bad").unwrap_err();
    assert!(format!("{refused:?}").contains("not this one"), "{refused:?}");
    assert_eq!(rev(&sandbox, &root, "HEAD"), head);
    reword::reword(&git, &root, &first, "good").unwrap();
    assert_eq!(sandbox.sh(&root, &["log", "-1", "--format=%B", "HEAD~1"]).trim(), "good\nChange: 1");
}

#[test]
fn a_cherry_pick_that_cannot_go_on_changes_nothing() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-qc", "other"]);
    let mut picked = Vec::new();
    for (file, text) in [("one.txt", "1"), ("README.md", "theirs\n"), ("free.txt", "theirs\n")] {
        write(&root.join(file), text);
        sandbox.sh(&root, &["add", "."]);
        sandbox.sh(&root, &["commit", "-qm", file]);
        picked.push(rev(&sandbox, &root, "HEAD"));
    }
    sandbox.sh(&root, &["switch", "-q", "main"]);
    write(&root.join("README.md"), "ours\n");
    sandbox.sh(&root, &["commit", "-qam", "ours"]);
    write(&root.join("staged.txt"), "staged");
    sandbox.sh(&root, &["add", "staged.txt"]);
    write(&root.join("free.txt"), "mine, not tracked");
    let state = || {
        let status = sandbox.sh(&root, &["status", "--porcelain"]);
        (rev(&sandbox, &root, "HEAD"), status, sandbox.sh(&root, &["stash", "list"]))
    };
    let before = state();

    // An untracked file is in the way of the second commit.
    let refused = operations::cherry_pick_many(&git, &root, &[picked[0].clone(), picked[2].clone()], true);
    assert!(refused.is_err());
    assert_eq!(state(), before);
    // Conflicts without a commit: nothing could be continued or aborted.
    for oids in [&picked[..2], &picked[1..2]] {
        let refused = operations::cherry_pick_many(&git, &root, oids, false).unwrap_err();
        assert!(matches!(refused, GitError::PickConflicts), "{refused:?}");
        assert_eq!(state(), before);
        assert!(!root.join(".git/sequencer").exists());
    }
}
