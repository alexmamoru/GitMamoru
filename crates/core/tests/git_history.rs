mod common;

use std::path::Path;

use common::{Sandbox, write};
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
