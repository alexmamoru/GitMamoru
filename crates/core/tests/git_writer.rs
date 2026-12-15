mod common;

use common::{Sandbox, write};
use gitmamoru_core::writer::{self, WriteTask};

#[test]
fn the_agent_gets_the_changes_of_each_task() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");

    // Nothing staged: nothing to write about, unless amending.
    assert!(writer::context(&git, &root, &WriteTask::Commit { amend: false }).is_err());
    let amend = writer::context(&git, &root, &WriteTask::Commit { amend: true }).unwrap();
    assert!(amend.contains("README.md"));

    write(&root.join("menu.txt"), "home\nabout\n");
    sandbox.sh(&root, &["add", "menu.txt"]);
    let commit = writer::context(&git, &root, &WriteTask::Commit { amend: false }).unwrap();
    assert!(commit.contains("Current branch: main"));
    assert!(commit.contains("Initial commit"), "recent titles for the style");
    assert!(commit.contains("+about"));

    sandbox.sh(&root, &["switch", "-q", "-c", "feature"]);
    sandbox.sh(&root, &["commit", "-qm", "Add the menu"]);
    let mr = WriteTask::MergeRequest { source: "feature".into(), target: "main".into() };
    let text = writer::context(&git, &root, &mr).unwrap();
    assert!(text.contains("- Add the menu"));
    assert!(text.contains("+home"));
    let bad = WriteTask::MergeRequest { source: "--all".into(), target: "main".into() };
    assert!(writer::context(&git, &root, &bad).is_err());

    let oid = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    let explain = writer::context(&git, &root, &WriteTask::Explain { oid }).unwrap();
    assert!(explain.contains("Add the menu") && explain.contains("+about"));
}
