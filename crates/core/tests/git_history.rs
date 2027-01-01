mod common;

use std::path::Path;

use common::{Sandbox, write};
use gitmamoru_core::git::blob::FileVersion;
use gitmamoru_core::git::diff::{self, DiffRequest, DiffSource, LineKind};
use gitmamoru_core::git::history;

fn commit(sandbox: &Sandbox, root: &Path, message: &str) -> String {
    sandbox.sh(root, &["add", "-A"]);
    sandbox.sh(root, &["commit", "-qm", message]);
    sandbox.sh(root, &["rev-parse", "HEAD"]).trim().to_owned()
}

#[test]
fn history_follows_renames_and_compares_versions() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("old name.txt"), "one\n");
    let first = commit(&sandbox, &root, "add");
    write(&root.join("old name.txt"), "one\ntwo\n");
    let second = commit(&sandbox, &root, "second line");
    sandbox.sh(&root, &["mv", "old name.txt", "new.txt"]);
    let renamed = commit(&sandbox, &root, "rename");
    write(&root.join("new.txt"), "one\ntwo\nthree\n");
    let third = commit(&sandbox, &root, "third line");
    write(&root.join("other.txt"), "x\n");
    commit(&sandbox, &root, "unrelated");

    let list = history::file_history(&git, &root, "new.txt").unwrap();
    let ids: Vec<&str> = list.iter().map(|c| c.oid.as_str()).collect();
    assert_eq!(ids, [third.as_str(), renamed.as_str(), second.as_str(), first.as_str()]);
    assert_eq!(list[0].path, "new.txt");
    assert_eq!(list[1].status, "R");
    assert_eq!(list[1].old_path.as_deref(), Some("old name.txt"));
    assert_eq!(list[2].path, "old name.txt");
    assert_eq!(list[3].status, "A");
    assert_eq!(list[0].subject, "third line");

    // The oldest against the newest version, across the rename (HIST-4).
    let request = DiffRequest {
        path: "new.txt".into(),
        old_path: None,
        source: DiffSource::Versions {
            from: Some(first.clone()),
            to: Some(third.clone()),
            from_path: Some("old name.txt".into()),
        },
        context: 3,
        ignore_whitespace: false,
        force: false,
    };
    let compared = diff::file_diff(&git, &root, &request).unwrap();
    assert_eq!(compared.old_path.as_deref(), Some("old name.txt"));
    let added: Vec<&str> = compared
        .hunks
        .iter()
        .flat_map(|h| &h.lines)
        .filter(|l| l.kind == LineKind::Added)
        .map(|l| l.text.as_str())
        .collect();
    assert_eq!(added, ["two", "three"]);
    // The first version against nothing: everything added.
    let request = DiffRequest {
        source: DiffSource::Versions { from: None, to: Some(first.clone()), from_path: None },
        path: "old name.txt".into(),
        ..request
    };
    assert!(diff::file_diff(&git, &root, &request).unwrap().new_file);

    // Historical content (HIST-3).
    assert_eq!(history::file_at(&git, &root, &second, "old name.txt").unwrap(), b"one\ntwo\n");
}

#[test]
fn blame_per_line_with_renames_and_uncommitted_lines() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("a.txt"), "one\n");
    let first = commit(&sandbox, &root, "first");
    sandbox.sh(&root, &["mv", "a.txt", "b.txt"]);
    write(&root.join("b.txt"), "one\ntwo\n");
    let second = commit(&sandbox, &root, "second");
    write(&root.join("b.txt"), "one\ntwo\nlocal\n");

    let blame = history::blame(&git, &root, "b.txt", None).unwrap();
    assert_eq!(blame.lines.len(), 3);
    let commit_of = |i: usize| &blame.commits[blame.lines[i].commit as usize];
    assert_eq!(commit_of(0).oid, first);
    assert_eq!(commit_of(0).path, "a.txt", "followed across the rename");
    assert_eq!(commit_of(0).summary, "first");
    assert_eq!(commit_of(1).oid, second);
    assert!(commit_of(2).oid.bytes().all(|b| b == b'0'), "not committed yet");
    assert_eq!(blame.lines[2].text, "local");

    let at_first = history::blame(&git, &root, "a.txt", Some(&first)).unwrap();
    assert_eq!(at_first.lines.len(), 1);

    // Binary files are refused.
    std::fs::write(root.join("bin.dat"), [0u8, 1, 2, 0, 10]).unwrap();
    commit(&sandbox, &root, "binary");
    assert!(history::blame(&git, &root, "bin.dat", None).is_err());
    assert!(history::blame(&git, &root, "../x", None).is_err());
}

/// The commit of each line; `None` for a line that is not committed.
fn line_commits(blame: &history::Blame) -> Vec<Option<&str>> {
    blame
        .lines
        .iter()
        .map(|line| blame.commits[line.commit as usize].oid.as_str())
        .map(|oid| (!oid.bytes().all(|b| b == b'0')).then_some(oid))
        .collect()
}

#[test]
fn blame_of_each_side_of_a_diff() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("a.txt"), "one\ntwo\nthree\nfour\n");
    let first = commit(&sandbox, &root, "first");
    write(&root.join("a.txt"), "one\ntwo\nthree\nfour\nfive\n");
    let second = commit(&sandbox, &root, "second");
    let (one, two) = (Some(first.as_str()), Some(second.as_str()));
    let of = |path: &str, version: &FileVersion, old: Option<&str>| {
        history::blame_version(&git, &root, path, version, old, &[])
    };

    // A staged line, and another one only in the working tree.
    write(&root.join("a.txt"), "one\nstaged\ntwo\nthree\nfour\nfive\n");
    sandbox.sh(&root, &["add", "a.txt"]);
    write(&root.join("a.txt"), "local\none\nstaged\ntwo\nthree\nfour\nfive\n");
    let head = of("a.txt", &FileVersion::Head, None).unwrap();
    assert_eq!(line_commits(&head), [one, one, one, one, two]);
    let index = of("a.txt", &FileVersion::Index, None).unwrap();
    assert_eq!(line_commits(&index), [one, None, one, one, one, two]);
    let worktree = of("a.txt", &FileVersion::Worktree, None).unwrap();
    assert_eq!(line_commits(&worktree), [None, one, None, one, one, one, two]);
    let parent = of("a.txt", &FileVersion::Parent { oid: second.clone() }, None).unwrap();
    assert_eq!(line_commits(&parent), [one; 4]);
    let at = of("a.txt", &FileVersion::Commit { oid: second.clone() }, None).unwrap();
    assert_eq!(line_commits(&at), [one, one, one, one, two]);

    // Moved without staging, then staged.
    sandbox.sh(&root, &["reset", "-q", "--hard"]);
    std::fs::rename(root.join("a.txt"), root.join("b.txt")).unwrap();
    let moved = of("b.txt", &FileVersion::Worktree, Some("a.txt")).unwrap();
    assert_eq!(line_commits(&moved), [one, one, one, one, two]);
    sandbox.sh(&root, &["add", "-A"]);
    let staged = of("b.txt", &FileVersion::Index, Some("a.txt")).unwrap();
    assert_eq!(line_commits(&staged), [one, one, one, one, two]);

    // A new file has no author yet, and bad input is refused.
    write(&root.join("new.txt"), "x\n");
    assert!(of("new.txt", &FileVersion::Worktree, None).is_err());
    assert!(of("b.txt", &FileVersion::Commit { oid: "--all".into() }, None).is_err());
    assert!(of("b.txt", &FileVersion::Worktree, Some("../a")).is_err());
}

#[test]
fn blame_of_a_merge_result_without_a_commit() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("a.txt"), "1\n2\n3\n4\n5\n6\n7\n8\n");
    let base = commit(&sandbox, &root, "base");
    write(&root.join("a.txt"), "1\n2\n3\n4\n5\n6\n7\n8\nsource\n");
    let source = commit(&sandbox, &root, "source");
    sandbox.sh(&root, &["checkout", "-q", "--detach", &base]);
    write(&root.join("a.txt"), "target\n1\n2\n3\n4\n5\n6\n7\n8\n");
    let target = commit(&sandbox, &root, "target");
    // What `git merge-tree` would give, with one line of nobody.
    write(&root.join("a.txt"), "target\n1\n2\n3\n4\n5\n6\n7\n8\nsource\nnobody\n");
    sandbox.sh(&root, &["add", "a.txt"]);
    let tree = sandbox.sh(&root, &["write-tree"]).trim().to_owned();

    let version = FileVersion::Commit { oid: tree };
    let parents = [target.clone(), source.clone()];
    let blame = history::blame_version(&git, &root, "a.txt", &version, None, &parents).unwrap();
    let commits = line_commits(&blame);
    assert_eq!(commits[0], Some(target.as_str()));
    assert_eq!(commits[1..9], [Some(base.as_str()); 8]);
    assert_eq!(commits[9..], [Some(source.as_str()), None]);
    assert_eq!(sandbox.sh(&root, &["rev-parse", "HEAD"]).trim(), target, "no ref moved");
    assert!(history::blame_version(&git, &root, "a.txt", &version, None, &["-x".into()]).is_err());
}

#[test]
fn annotating_runs_no_converter_of_the_repository() {
    use gitmamoru_core::git::history::blame;
    let sandbox = Sandbox::new();
    let root = sandbox.repo("r");
    write(&root.join(".gitattributes"), "*.txt diff=own\n");
    write(&root.join("a.txt"), "one\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "a"]);
    let ran = sandbox.path("ran");
    sandbox.sh(&root, &["config", "diff.own.textconv", &format!("touch {}; cat", ran.display())]);
    blame(&sandbox.git(), &root, "a.txt", None).unwrap();
    assert!(!ran.exists());
}
