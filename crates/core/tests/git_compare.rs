mod common;

use common::{Sandbox, write};
use gitmamoru_core::git::commit::ChangedFile;
use gitmamoru_core::git::compare;
use gitmamoru_core::git::diff::{self, DiffRequest, DiffSource, LineKind};
use gitmamoru_core::git::status::ChangeKind;

#[test]
fn compares_branches_tags_commits_and_the_working_tree() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let start = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    sandbox.sh(&root, &["tag", "v1"]);
    sandbox.sh(&root, &["switch", "-q", "-c", "feature"]);
    write(&root.join("f.txt"), "feature\n");
    sandbox.sh(&root, &["add", "f.txt"]);
    sandbox.sh(&root, &["commit", "-qm", "feature one"]);
    sandbox.sh(&root, &["mv", "README.md", "READ.md"]);
    sandbox.sh(&root, &["commit", "-qm", "feature two"]);
    sandbox.sh(&root, &["switch", "-q", "main"]);
    write(&root.join("m.txt"), "main\n");
    sandbox.sh(&root, &["add", "m.txt"]);
    sandbox.sh(&root, &["commit", "-qm", "main one"]);

    let result = compare::compare(&git, &root, "refs/heads/main", Some("refs/heads/feature")).unwrap();
    assert_eq!(result.ahead_total, 2);
    assert_eq!(result.behind_total, 1);
    assert_eq!(result.ahead[0].subject, "feature two");
    assert_eq!(result.behind[0].subject, "main one");
    assert_eq!(result.merge_base.as_deref(), Some(start.as_str()));
    let mut files: Vec<(String, ChangeKind)> = result.files.iter().map(|f| (f.path.clone(), f.kind)).collect();
    files.sort_by(|a, b| a.0.cmp(&b.0));
    assert_eq!(
        files,
        [
            ("READ.md".to_owned(), ChangeKind::Renamed),
            ("f.txt".to_owned(), ChangeKind::Added),
            ("m.txt".to_owned(), ChangeKind::Deleted),
        ]
    );
    let renamed: &ChangedFile = result.files.iter().find(|f| f.path == "READ.md").unwrap();
    assert_eq!(renamed.orig_path.as_deref(), Some("README.md"));

    // A tag against a commit, and a commit against the working tree (CMP-2, CMP-5).
    let tag = compare::compare(&git, &root, "refs/tags/v1", Some(&result.base)).unwrap();
    assert_eq!(tag.ahead_total, 1);
    write(&root.join("m.txt"), "main\nlocal\n");
    let work = compare::compare(&git, &root, &start, None).unwrap();
    assert!(work.target.is_none());
    assert_eq!(work.files.len(), 1);
    let request = DiffRequest {
        path: "m.txt".into(),
        old_path: None,
        source: DiffSource::Versions { from: Some(start.clone()), to: None, from_path: None },
        context: 3,
        ignore_whitespace: false,
        force: false,
    };
    let lines: Vec<String> = diff::file_diff(&git, &root, &request)
        .unwrap()
        .hunks
        .iter()
        .flat_map(|h| h.lines.iter())
        .filter(|l| l.kind == LineKind::Added)
        .map(|l| l.text.clone())
        .collect();
    assert_eq!(lines, ["main", "local"]);

    assert!(compare::compare(&git, &root, "main", None).is_err(), "full names only");
    assert!(compare::compare(&git, &root, "--all", None).is_err());
}
