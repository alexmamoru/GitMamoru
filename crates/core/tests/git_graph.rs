mod common;

use std::fs;

use common::{Sandbox, write};
use gitmamoru_core::git::commit;
use gitmamoru_core::git::graph::EdgeKind;
use gitmamoru_core::git::log::CommitFilter;
use gitmamoru_core::git::refs::{self, RefKind};
use gitmamoru_core::git::repository::snapshot;
use gitmamoru_core::git::session::trace::TraceLink;
use gitmamoru_core::git::session::{GraphQuery, GraphRow, GraphSession, RowKind};
use gitmamoru_core::git::status::ChangeKind;

/// Commits with distinct, increasing timestamps so the order is fixed.
struct History<'a> {
    sandbox: &'a Sandbox,
    root: std::path::PathBuf,
    clock: i64,
}

impl<'a> History<'a> {
    fn new(sandbox: &'a Sandbox) -> Self {
        let root = sandbox.path("repo");
        fs::create_dir_all(&root).unwrap();
        sandbox.sh(&root, &["init", "-q", "-b", "main"]);
        Self { sandbox, root, clock: 1_700_000_000 }
    }

    /// Runs git with author and committer dates one minute after the previous call.
    fn git(&mut self, args: &[&str]) -> String {
        self.clock += 60;
        self.sandbox.sh_dated(&self.root, args, self.clock)
    }

    fn commit(&mut self, message: &str, author: &str) {
        write(&self.root.join(format!("{message}.txt")), message);
        self.git(&["add", "-A"]);
        let author = format!("--author={author} <{}@example.org>", author.to_lowercase());
        self.git(&["commit", "-q", "-m", message, &author]);
    }

    fn rev(&self, name: &str) -> String {
        self.sandbox.sh(&self.root, &["rev-parse", name]).trim().to_owned()
    }
}

fn all_rows(session: &mut GraphSession) -> Vec<GraphRow> {
    let page = session.rows(0, 2000).unwrap();
    assert!(page.done);
    page.rows
}

fn subjects(rows: &[GraphRow]) -> Vec<&str> {
    rows.iter().map(|r| r.subject.as_str()).collect()
}

/// a1 - a2 ----- m - a3   (main)
///   \          /
///    s1 - s2 -'          (side, merged)
///          \
///           t1           (topic, tag v1 on s1)
fn build(history: &mut History<'_>) {
    history.commit("a1", "Ann");
    history.git(&["checkout", "-q", "-b", "side"]);
    history.commit("s1", "Bob");
    history.git(&["tag", "-a", "v1", "-m", "release"]);
    history.commit("s2", "Bob");
    history.git(&["checkout", "-q", "-b", "topic"]);
    history.commit("t1", "Cid");
    history.git(&["checkout", "-q", "main"]);
    history.commit("a2", "Ann");
    history.git(&["merge", "-q", "--no-ff", "side", "-m", "m"]);
    history.commit("a3", "Ann");
}

#[test]
fn graph_of_branches_merges_and_tags() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let mut history = History::new(&sandbox);
    build(&mut history);
    let root = history.root.clone();

    let (mut session, info) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    let rows = all_rows(&mut session);
    assert_eq!(rows.len(), 7);
    assert!(rows.iter().all(|r| r.kind == RowKind::Commit && r.matched.is_none()));

    // Every commit comes before its parents.
    for (i, row) in rows.iter().enumerate() {
        for parent in &row.parents {
            let at = rows.iter().position(|r| &r.oid == parent).unwrap();
            assert!(at > i, "{} before its parent", row.subject);
        }
    }
    let merge = rows.iter().find(|r| r.subject == "m").unwrap();
    assert_eq!(merge.parents.len(), 2);
    assert_eq!(merge.edges.iter().filter(|e| e.kind == EdgeKind::Out).count(), 2);
    let a1 = rows.iter().find(|r| r.subject == "a1").unwrap();
    assert!(a1.edges.iter().filter(|e| e.kind == EdgeKind::In).count() >= 2, "fork point joins lines");

    let names: Vec<(&str, RefKind)> = info.refs.iter().map(|r| (r.name.as_str(), r.kind)).collect();
    assert!(names.contains(&("main", RefKind::Local)));
    assert!(names.contains(&("v1", RefKind::Tag)));
    let v1 = info.refs.iter().find(|r| r.name == "v1").unwrap();
    assert_eq!(v1.oid, history.rev("v1^{commit}"), "annotated tags point at their commit");
    assert!(info.refs.iter().find(|r| r.name == "main").unwrap().is_head);

    // Each commit knows the branch of its line.
    let line = |subject: &str| rows.iter().find(|r| r.subject == subject).and_then(|r| r.line_ref.clone());
    assert_eq!(line("a3").as_deref(), Some("refs/heads/main"));
    assert_eq!(line("a2").as_deref(), Some("refs/heads/main"));
    assert_eq!(line("t1").as_deref(), Some("refs/heads/topic"));
    // s2 is where `side` points; s1 lies below it on the same line.
    assert_eq!(line("s1").as_deref(), Some("refs/heads/side"));

    // Reloading gives the same layout (GRAPH-10).
    let (mut again, _) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    assert_eq!(all_rows(&mut again), rows);
}

#[test]
fn branch_filter_and_commit_filters() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let mut history = History::new(&sandbox);
    build(&mut history);
    let root = history.root.clone();

    let topic = GraphQuery { refs: Some(vec!["refs/heads/topic".into()]), ..Default::default() };
    let (mut session, _) = GraphSession::start(&git, &root, &topic).unwrap();
    assert_eq!(subjects(&all_rows(&mut session)), ["t1", "s2", "s1", "a1"]);

    let bob = CommitFilter { author: Some("BOB".into()), ..Default::default() };
    let query = GraphQuery { filter: bob.clone(), ..Default::default() };
    let (mut session, info) = GraphSession::start(&git, &root, &query).unwrap();
    assert_eq!(info.match_count, Some(2));
    let rows = all_rows(&mut session);
    assert_eq!(rows.len(), 7, "the graph keeps every commit");
    let matched: Vec<&str> = rows.iter().filter(|r| r.matched == Some(true)).map(|r| r.subject.as_str()).collect();
    assert_eq!(matched, ["s2", "s1"]);
    let first = session.find_match(None, true).unwrap().unwrap();
    assert_eq!(rows[first as usize].subject, "s2");
    let second = session.find_match(Some(first as usize), true).unwrap().unwrap();
    assert_eq!(rows[second as usize].subject, "s1");
    assert_eq!(session.find_match(Some(second as usize), true).unwrap(), None);
    assert_eq!(session.find_match(Some(second as usize), false).unwrap(), Some(first));

    // Composed filters: author AND message.
    let both = CommitFilter { author: Some("bob".into()), text: Some("S1".into()), ..Default::default() };
    let flat = GraphQuery { filter: both, flat: true, ..Default::default() };
    let (mut session, _) = GraphSession::start(&git, &root, &flat).unwrap();
    let rows = all_rows(&mut session);
    assert_eq!(subjects(&rows), ["s1"]);
    assert!(rows[0].edges.is_empty());

    // Regular-expression characters are plain text.
    let literal = CommitFilter { text: Some("a.".into()), ..Default::default() };
    let (_, info) = GraphSession::start(&git, &root, &GraphQuery { filter: literal, ..Default::default() }).unwrap();
    assert_eq!(info.match_count, Some(0));
}

#[test]
fn working_tree_row_detached_head_and_locate() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let mut history = History::new(&sandbox);
    build(&mut history);
    let root = history.root.clone();
    write(&root.join("dirty.txt"), "x");

    let query = GraphQuery { working_tree: true, ..Default::default() };
    let (mut session, _) = GraphSession::start(&git, &root, &query).unwrap();
    let rows = all_rows(&mut session);
    assert_eq!(rows[0].kind, RowKind::WorkingTree);
    assert_eq!(rows[0].parents, [history.rev("HEAD")]);
    let head_row = rows.iter().position(|r| r.oid == history.rev("HEAD")).unwrap();
    assert_eq!(rows[head_row].lane, rows[0].lane, "HEAD continues the working-tree line");

    let s1 = history.rev("v1^{commit}");
    let at = session.locate(&s1).unwrap().unwrap();
    assert_eq!(rows[at as usize].subject, "s1");
    assert_eq!(session.locate("0000000000000000000000000000000000000000").unwrap(), None);

    history.git(&["checkout", "-q", "--detach", "HEAD~1"]);
    let (mut session, info) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    assert!(matches!(info.head, gitmamoru_core::git::status::Head::Detached { .. }));
    assert_eq!(all_rows(&mut session).len(), 7);
}

#[test]
fn empty_repository_and_octopus_merge() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let empty = sandbox.path("empty");
    fs::create_dir(&empty).unwrap();
    sandbox.sh(&empty, &["init", "-q"]);
    let query = GraphQuery { working_tree: true, ..Default::default() };
    let (mut session, _) = GraphSession::start(&git, &empty, &query).unwrap();
    let page = session.rows(0, 100).unwrap();
    assert!(page.done);
    assert_eq!(page.rows.len(), 1, "only the working-tree row");

    let mut history = History::new(&sandbox);
    history.commit("base", "Ann");
    for name in ["x", "y", "z"] {
        history.git(&["checkout", "-q", "-b", name, "main"]);
        history.commit(name, "Ann");
    }
    history.git(&["checkout", "-q", "main"]);
    // Without its own commit, main would be dropped from the merge as an ancestor.
    history.commit("main-work", "Ann");
    history.git(&["merge", "-q", "x", "y", "z", "-m", "octopus"]);
    let (mut session, _) = GraphSession::start(&git, &history.root, &GraphQuery::default()).unwrap();
    let rows = all_rows(&mut session);
    let octopus = rows.iter().find(|r| r.subject == "octopus").unwrap();
    assert_eq!(octopus.parents.len(), 4);
    let mut targets: Vec<u16> = octopus.edges.iter().filter(|e| e.kind == EdgeKind::Out).map(|e| e.to).collect();
    targets.sort_unstable();
    targets.dedup();
    assert_eq!(targets.len(), 4, "one lane per parent");
}

#[test]
fn dropping_a_session_stops_git_log() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let mut history = History::new(&sandbox);
    for i in 0..30 {
        history.commit(&format!("c{i}"), "Ann");
    }
    let (mut session, _) = GraphSession::start(&git, &history.root, &GraphQuery::default()).unwrap();
    let page = session.rows(0, 5).unwrap();
    assert_eq!(page.rows.len(), 5);
    drop(session);
}

#[test]
fn commit_details_and_refs_fingerprint() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let mut history = History::new(&sandbox);
    build(&mut history);
    let root = history.root.clone();

    let merge = commit::details(&git, &root, &history.rev("HEAD~1")).unwrap();
    assert_eq!(merge.message, "m");
    assert_eq!(merge.parents.len(), 2);
    let names: Vec<&str> = merge.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(names, ["s1.txt", "s2.txt"], "merge files are compared with the first parent");

    let first = commit::details(&git, &root, &history.rev("HEAD~1^1~1")).unwrap();
    assert_eq!(first.author.name, "Ann");
    let root_commit = history.sandbox.sh(&root, &["rev-list", "--max-parents=0", "HEAD"]);
    let initial = commit::details(&git, &root, root_commit.trim()).unwrap();
    assert!(initial.parents.is_empty());
    assert_eq!(initial.files[0].kind, ChangeKind::Added);

    history.git(&["mv", "a1.txt", "renamed.txt"]);
    history.git(&["commit", "-q", "-m", "rename\n\nBody line."]);
    let renamed = commit::details(&git, &root, &history.rev("HEAD")).unwrap();
    assert_eq!(renamed.message, "rename\n\nBody line.");
    assert_eq!(renamed.files[0].orig_path.as_deref(), Some("a1.txt"));

    assert!(commit::details(&git, &root, "--all").is_err());

    let before = snapshot(&git, &root, 0).unwrap().refs_fingerprint;
    write(&root.join("untracked.txt"), "u");
    assert_eq!(snapshot(&git, &root, 0).unwrap().refs_fingerprint, before, "file changes keep it");
    history.git(&["branch", "new-branch"]);
    let after = snapshot(&git, &root, 0).unwrap().refs_fingerprint;
    assert_ne!(after, before, "a new branch changes it");
    let (_, info) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    assert_eq!(info.fingerprint, after, "graph and snapshot agree");
    assert!(refs::list(&git, &root).unwrap().iter().any(|r| r.name == "new-branch"));
}

#[test]
fn stashes_sit_above_their_commit_with_a_dotted_line() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("README.md"), "one\n");
    sandbox.sh(&root, &["stash", "push", "-q", "-m", "first"]);
    write(&root.join("README.md"), "two\n");
    sandbox.sh(&root, &["stash", "push", "-q", "-m", "second"]);
    let head = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();

    let query = GraphQuery { working_tree: true, ..GraphQuery::default() };
    let (mut session, _) = GraphSession::start(&git, &root, &query).unwrap();
    let rows = session.rows(0, 10).unwrap().rows;
    let kinds: Vec<RowKind> = rows.iter().map(|r| r.kind).collect();
    assert_eq!(kinds, [RowKind::WorkingTree, RowKind::Stash, RowKind::Stash, RowKind::Commit]);
    assert_eq!(rows[1].subject, "second");
    assert_eq!(rows[2].subject, "first");
    assert_eq!(rows[3].oid, head);
    // Each stash has its own lane, dotted down to the commit, which keeps the solid line.
    assert_ne!(rows[1].lane, rows[2].lane);
    assert!(rows[1].edges.iter().filter(|e| e.kind == EdgeKind::Out).all(|e| e.dashed));
    assert!(rows[3].edges.iter().filter(|e| e.kind == EdgeKind::In && e.dashed).count() == 2);
    assert!(rows[3].edges.iter().filter(|e| e.kind == EdgeKind::Out).all(|e| !e.dashed));

    // Without uncommitted changes the stashes are still shown.
    let (mut clean, _) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    let kinds: Vec<RowKind> = clean.rows(0, 10).unwrap().rows.iter().map(|r| r.kind).collect();
    assert_eq!(kinds, [RowKind::Stash, RowKind::Stash, RowKind::Commit]);

    // Showing chosen branches only, or a flat list: no stashes.
    let refs = GraphQuery { refs: Some(vec!["refs/heads/main".into()]), ..GraphQuery::default() };
    let (mut chosen, _) = GraphSession::start(&git, &root, &refs).unwrap();
    assert!(chosen.rows(0, 10).unwrap().rows.iter().all(|r| r.kind == RowKind::Commit));
}

#[test]
fn stashes_take_their_place_in_time_among_other_branches() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("a.txt"), "a\n");
    sandbox.sh_dated(&root, &["add", "a.txt"], 1_000_000);
    sandbox.sh_dated(&root, &["commit", "-qm", "base"], 1_000_000);
    // Another branch gets a newer commit than the stash, and an older one.
    sandbox.sh(&root, &["switch", "-q", "-c", "other"]);
    write(&root.join("b.txt"), "b\n");
    sandbox.sh(&root, &["add", "b.txt"]);
    sandbox.sh_dated(&root, &["commit", "-qm", "older than stash"], 2_000_000);
    write(&root.join("c.txt"), "c\n");
    sandbox.sh(&root, &["add", "c.txt"]);
    sandbox.sh_dated(&root, &["commit", "-qm", "newer than stash"], 4_000_000);
    sandbox.sh(&root, &["switch", "-q", "main"]);
    write(&root.join("a.txt"), "changed\n");
    sandbox.sh_dated(&root, &["stash", "push", "-q", "-m", "on main"], 3_000_000);

    let (mut session, _) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    let subjects: Vec<String> = session.rows(0, 10).unwrap().rows.iter().map(|r| r.subject.clone()).collect();
    assert_eq!(subjects, ["newer than stash", "on main", "older than stash", "base", "Initial commit"]);

    // A commit made in the same second as the stash (a merge after an automatic
    // stash) stays above it.
    sandbox.sh(&root, &["switch", "-q", "-c", "side", "other~1"]);
    write(&root.join("d.txt"), "d\n");
    sandbox.sh(&root, &["add", "d.txt"]);
    sandbox.sh_dated(&root, &["commit", "-qm", "same second"], 3_000_000);
    let (mut session, _) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    let subjects: Vec<String> = session.rows(0, 10).unwrap().rows.iter().map(|r| r.subject.clone()).collect();
    assert_eq!(subjects[..4], ["newer than stash", "same second", "on main", "older than stash"]);
}

#[test]
fn other_worktrees_with_changes_sit_above_their_head() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["switch", "-q", "-c", "side"]);
    write(&root.join("s.txt"), "s\n");
    sandbox.sh(&root, &["add", "s.txt"]);
    sandbox.sh(&root, &["commit", "-qm", "side work"]);
    sandbox.sh(&root, &["switch", "-q", "main"]);
    let other = sandbox.path("other");
    sandbox.sh(&root, &["worktree", "add", "-q", "-b", "wt", other.to_str().unwrap(), "main"]);

    // A clean worktree gets no row.
    let (mut clean, _) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    assert!(clean.rows(0, 10).unwrap().rows.iter().all(|r| r.kind == RowKind::Commit));

    write(&other.join("README.md"), "changed\n");
    write(&other.join("new.txt"), "new\n");
    let (mut session, _) = GraphSession::start(&git, &root, &GraphQuery::default()).unwrap();
    let rows = session.rows(0, 10).unwrap().rows;
    let kinds: Vec<RowKind> = rows.iter().map(|r| r.kind).collect();
    // Placed by its HEAD, not by time: below the newer commit of another branch.
    assert_eq!(kinds, [RowKind::Commit, RowKind::Worktree, RowKind::Commit]);
    assert_eq!(rows[0].subject, "side work");
    let path = std::fs::canonicalize(&other).unwrap();
    assert_eq!(std::fs::canonicalize(&rows[1].subject).unwrap(), path);
    assert!(rows[1].oid.is_empty());
    assert!(rows[1].edges.iter().filter(|e| e.kind == EdgeKind::Out).all(|e| e.dashed));

    // Seen from the other worktree, the main one is clean: no row there.
    let (mut there, _) = GraphSession::start(&git, &other, &GraphQuery::default()).unwrap();
    assert!(there.rows(0, 10).unwrap().rows.iter().all(|r| r.kind == RowKind::Commit));
}

#[test]
fn path_and_commit_type_filters() {
    use gitmamoru_core::git::log::CommitFilter;
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    std::fs::create_dir_all(root.join("src")).unwrap();
    write(&root.join("src/a.txt"), "a\n");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "feat(core): add a"]);
    write(&root.join("doc.md"), "d\n");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "docs: describe"]);
    sandbox.sh(&root, &["switch", "-q", "-c", "side"]);
    write(&root.join("src/b.txt"), "b\n");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "fix!: b"]);
    sandbox.sh(&root, &["switch", "-q", "main"]);
    sandbox.sh(&root, &["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);

    let subjects = |filter: CommitFilter| -> Vec<String> {
        let query = GraphQuery { filter, flat: true, ..GraphQuery::default() };
        let (mut session, _) = GraphSession::start(&git, &root, &query).unwrap();
        session.rows(0, 50).unwrap().rows.iter().map(|r| r.subject.clone()).collect()
    };
    assert_eq!(
        subjects(CommitFilter { path: Some("src".into()), ..Default::default() }),
        ["fix!: b", "feat(core): add a"]
    );
    assert_eq!(subjects(CommitFilter { kind: Some("merge".into()), ..Default::default() }), ["Merge side"]);
    assert_eq!(subjects(CommitFilter { kind: Some("fix".into()), ..Default::default() }), ["fix!: b"]);
    assert_eq!(
        subjects(CommitFilter { kind: Some("feat".into()), text: Some("add".into()), ..Default::default() }),
        ["feat(core): add a"]
    );
    assert!(
        subjects(CommitFilter { kind: Some("feat".into()), text: Some("describe".into()), ..Default::default() })
            .is_empty()
    );
    // Marking in the graph: the merge and two commits touch src... only the two change it.
    let query = GraphQuery {
        filter: CommitFilter { path: Some("src/b.txt".into()), ..Default::default() },
        ..GraphQuery::default()
    };
    let (_, info) = GraphSession::start(&git, &root, &query).unwrap();
    assert_eq!(info.match_count, Some(1));
}

/// What a highlighted branch consists of, by subjects.
fn traced(sandbox: &Sandbox, root: &std::path::Path, commit: &str) -> (Option<String>, Vec<String>, String, String) {
    let mut session = GraphSession::start(&sandbox.git(), root, &GraphQuery::default()).unwrap().0;
    let rows = all_rows(&mut session);
    let oid = &rows.iter().find(|r| r.subject == commit).unwrap().oid;
    let trace = session.trace_branch(oid, None).unwrap().unwrap();
    let subject = |i: u32| rows[i as usize].subject.clone();
    let link = |l: &TraceLink| format!("{} @ {}", l.name.as_deref().unwrap_or("?"), subject(l.index));
    // Every part of a line exists in the rows it runs through.
    for line in &trace.lines {
        assert!(line.from < line.to);
        for i in line.from..=line.to {
            assert!(rows[i as usize].edges.iter().any(|e| e.color == line.color), "{line:?} at row {i}");
        }
    }
    (
        trace.name.clone(),
        trace.commits.iter().map(|&i| subject(i)).collect(),
        trace.base.as_ref().map(&link).unwrap_or_default(),
        trace.merges.iter().map(&link).collect::<Vec<_>>().join(", "),
    )
}

#[test]
fn a_branch_is_traced_to_its_start_and_its_merges() {
    let sandbox = Sandbox::new();
    let mut h = History::new(&sandbox);
    h.commit("p1", "Ann");
    h.git(&["branch", "-m", "prod"]);
    h.git(&["branch", "preprod"]);
    h.commit("p2", "Ann");
    h.git(&["checkout", "-q", "-b", "topic"]);
    h.commit("t1", "Bob");
    h.git(&["checkout", "-q", "-b", "topic_2"]);
    h.commit("s1", "Bob");
    h.git(&["checkout", "-q", "topic"]);
    h.commit("t2", "Bob");
    h.git(&["checkout", "-q", "topic_2"]);
    h.git(&["merge", "-q", "--no-ff", "topic", "-m", "Merge branch 'topic' into 'topic_2'"]);
    h.git(&["checkout", "-q", "preprod"]);
    h.git(&["merge", "-q", "--no-ff", "topic", "-m", "by hand"]);
    h.git(&["checkout", "-q", "topic"]);
    h.commit("t3", "Bob");
    h.git(&["checkout", "-q", "prod"]);
    h.commit("p3", "Ann");

    let own = |names: &[&str]| names.iter().map(|n| (*n).to_owned()).collect::<Vec<_>>();
    // From any of its commits, also one that other branches share.
    for commit in ["t3", "t2"] {
        let (name, commits, base, merges) = traced(&sandbox, &h.root, commit);
        assert_eq!(name.as_deref(), Some("topic"));
        assert_eq!(commits, own(&["t3", "t2", "t1"]));
        assert_eq!(base, "prod @ p2");
        assert_eq!(merges, "preprod @ by hand, topic_2 @ Merge branch 'topic' into 'topic_2'");
    }
    // A branch made from a topic is followed to the main branch too.
    let (name, commits, base, merges) = traced(&sandbox, &h.root, "s1");
    assert_eq!(name.as_deref(), Some("topic_2"));
    assert_eq!(commits, own(&["Merge branch 'topic' into 'topic_2'", "s1", "t1"]));
    assert_eq!((base.as_str(), merges.as_str()), ("prod @ p2", ""));
    // A main branch goes down to the first commit.
    let (name, commits, base, _) = traced(&sandbox, &h.root, "p3");
    assert_eq!(name.as_deref(), Some("prod"));
    assert_eq!(commits, own(&["p3", "p2", "p1"]));
    assert_eq!(base, "");
    // A branch with no commits of its own starts at its tip.
    h.git(&["checkout", "-q", "-b", "fresh"]);
    let mut session = GraphSession::start(&sandbox.git(), &h.root, &GraphQuery::default()).unwrap().0;
    let trace = session.trace_branch(&h.rev("fresh"), Some("refs/heads/fresh")).unwrap().unwrap();
    assert_eq!(trace.name.as_deref(), Some("fresh"));
    assert_eq!((trace.commits.len(), trace.lines.len()), (1, 0));
    assert_eq!(trace.base.unwrap().name.as_deref(), Some("prod"));
}

#[test]
fn a_deleted_branch_is_named_by_its_merge_and_other_names_start_at_the_fork() {
    let sandbox = Sandbox::new();
    let mut h = History::new(&sandbox);
    h.commit("a1", "Ann");
    h.git(&["branch", "-m", "work"]);
    h.git(&["checkout", "-q", "-b", "gone"]);
    h.commit("g1", "Bob");
    h.commit("g2", "Bob");
    h.git(&["checkout", "-q", "work"]);
    h.commit("a2", "Ann");
    h.git(&["merge", "-q", "--no-ff", "gone", "-m", "Merge branch 'gone' into work"]);
    h.git(&["branch", "-D", "gone"]);
    let (name, commits, base, merges) = traced(&sandbox, &h.root, "g1");
    assert_eq!(name.as_deref(), Some("gone"));
    assert_eq!(commits, ["g2", "g1"]);
    assert_eq!(base, "work @ a1");
    assert_eq!(merges, "work @ Merge branch 'gone' into work");
}
