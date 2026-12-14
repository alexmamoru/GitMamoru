mod common;

use common::{Sandbox, write};
use gitmamoru_core::git::CancelToken;
use gitmamoru_core::git::sync::RemoteRun;
use gitmamoru_core::git::tags::{self, TagRequest};

fn head(sandbox: &Sandbox, root: &std::path::Path) -> String {
    sandbox.sh(root, &["rev-parse", "HEAD"]).trim().to_owned()
}

#[test]
fn lightweight_and_annotated_tags() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let target = head(&sandbox, &root);

    tags::create(&git, &root, &TagRequest { name: "v1".into(), target: target.clone(), message: None }).unwrap();
    let light = tags::details(&git, &root, "v1").unwrap();
    assert!(!light.annotated);
    assert_eq!(light.target, target);
    assert_eq!(light.message, None);

    let text = "Release 2\n\nWith -dashes and \"quotes\".";
    tags::create(&git, &root, &TagRequest { name: "v2".into(), target: target.clone(), message: Some(text.into()) })
        .unwrap();
    let annotated = tags::details(&git, &root, "v2").unwrap();
    assert!(annotated.annotated);
    assert_eq!(annotated.target, target, "the target is the commit, not the tag object");
    assert_eq!(annotated.message.as_deref(), Some(text));
    assert!(annotated.tagger_name.is_some() && annotated.tagger_time.is_some());

    // Existing names and bad names are refused.
    assert!(
        tags::create(&git, &root, &TagRequest { name: "v1".into(), target: target.clone(), message: None }).is_err()
    );
    assert!(
        tags::create(&git, &root, &TagRequest { name: "-x".into(), target: target.clone(), message: None }).is_err()
    );
    assert!(tags::create(&git, &root, &TagRequest { name: "a..b".into(), target, message: None }).is_err());

    tags::delete(&git, &root, "v1").unwrap();
    assert!(tags::details(&git, &root, "v1").is_err());
}

#[test]
fn push_and_delete_a_tag_on_a_remote() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let server = sandbox.path("server.git");
    sandbox.sh(&sandbox.path(""), &["init", "-q", "--bare", server.to_str().unwrap()]);
    sandbox.sh(&root, &["remote", "add", "origin", server.to_str().unwrap()]);
    write(&root.join("x.txt"), "x");
    let target = head(&sandbox, &root);
    tags::create(&git, &root, &TagRequest { name: "v1".into(), target, message: Some("one".into()) }).unwrap();

    let cancel = CancelToken::new();
    let mut progress = |_| {};
    tags::push(&git, &root, "origin", "v1", RemoteRun { askpass: None, cancel: &cancel, on_progress: &mut progress })
        .unwrap();
    assert!(sandbox.sh(&server, &["tag"]).contains("v1"));
    tags::delete_remote(
        &git,
        &root,
        "origin",
        "v1",
        RemoteRun { askpass: None, cancel: &cancel, on_progress: &mut progress },
    )
    .unwrap();
    assert!(!sandbox.sh(&server, &["tag"]).contains("v1"));
}
