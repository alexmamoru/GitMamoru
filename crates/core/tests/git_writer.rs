mod common;

use common::{Sandbox, write};
use gitmamoru_core::writer::{self, WriteTask};

#[test]
fn the_agent_gets_the_changes_of_each_task() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");

    // Nothing staged: nothing to write about, unless amending.
    assert!(writer::context(&git, &root, &WriteTask::Commit { amend: false }, 500).is_err());
    let amend = writer::context(&git, &root, &WriteTask::Commit { amend: true }, 500).unwrap();
    assert!(amend.contains("README.md"));

    write(&root.join("menu.txt"), "home\nabout\n");
    sandbox.sh(&root, &["add", "menu.txt"]);
    let commit = writer::context(&git, &root, &WriteTask::Commit { amend: false }, 500).unwrap();
    assert!(commit.contains("Current branch: main"));
    assert!(commit.contains("Initial commit"), "recent titles for the style");
    assert!(commit.contains("+about"));

    sandbox.sh(&root, &["switch", "-q", "-c", "feature"]);
    sandbox.sh(&root, &["commit", "-qm", "Add the menu"]);
    let mr = WriteTask::MergeRequest { source: "feature".into(), target: "main".into() };
    let text = writer::context(&git, &root, &mr, 500).unwrap();
    assert!(text.contains("- Add the menu"));
    assert!(text.contains("+home"));
    let bad = WriteTask::MergeRequest { source: "--all".into(), target: "main".into() };
    assert!(writer::context(&git, &root, &bad, 500).is_err());

    let oid = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    let explain = writer::context(&git, &root, &WriteTask::Explain { oid }, 500).unwrap();
    assert!(explain.contains("Add the menu") && explain.contains("+about"));
}

#[test]
fn images_binary_and_large_files_are_given_by_name_only() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("menu.txt"), "home\n");
    write(&root.join("logo.svg"), "<svg>secret-drawing</svg>\n");
    std::fs::write(root.join("blob.dat"), [0u8, 159, 146, 150, 0, 1]).unwrap();
    let big: String = (0..30).map(|i| format!("lock line {i}\n")).collect();
    write(&root.join("composer.lock"), &big);
    sandbox.sh(&root, &["add", "-A"]);

    let text = writer::context(&git, &root, &WriteTask::Commit { amend: false }, 20).unwrap();
    // Every file is named in the summary…
    for name in ["menu.txt", "logo.svg", "blob.dat", "composer.lock"] {
        assert!(text.contains(name), "{name} named");
    }
    // …but only the small text file's content is given.
    assert!(text.contains("+home"));
    assert!(!text.contains("secret-drawing"));
    assert!(!text.contains("lock line 7"));
    assert!(text.contains("- logo.svg (image or binary type)"));
    assert!(text.contains("- blob.dat (binary)"));
    assert!(text.contains("- composer.lock (30 changed lines)"));

    // Without a limit, large files are given whole.
    let all = writer::context(&git, &root, &WriteTask::Commit { amend: false }, 0).unwrap();
    assert!(all.contains("lock line 7"));
}
