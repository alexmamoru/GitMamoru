mod common;

use std::fs;
use std::path::Path;

use common::{Sandbox, write};
use gitmamoru_core::git::Git;
use gitmamoru_core::git::diff::{DiffRequest, DiffSource, HunkSelection, LineKind, apply_selection, file_diff};

fn request(path: &str, source: DiffSource) -> DiffRequest {
    DiffRequest { path: path.into(), old_path: None, source, context: 3, ignore_whitespace: false, force: false }
}

/// Content of `path` in the index.
fn staged(sandbox: &Sandbox, root: &Path, path: &str) -> Vec<u8> {
    let out = std::process::Command::new("git")
        .args(["show", &format!(":{path}")])
        .current_dir(root)
        .env("HOME", sandbox.home())
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .unwrap();
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    out.stdout
}

fn stage_lines(git: &Git, root: &Path, path: &str, source: DiffSource, selection: Vec<HunkSelection>) {
    let req = request(path, source);
    let diff = file_diff(git, root, &req).unwrap();
    apply_selection(git, root, &req, &diff.fingerprint, &selection).unwrap();
}

fn numbered(n: usize) -> String {
    (1..=n).map(|i| format!("line {i}\n")).collect()
}

/// A file of 30 lines, committed, then changed at the top and at the bottom.
fn two_hunks(sandbox: &Sandbox) -> (Git, std::path::PathBuf, String) {
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("f.txt"), &numbered(30));
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "f"]);
    let changed = numbered(30).replace("line 2\n", "line 2 changed\n").replace("line 29\n", "line 29\nline 29b\n");
    write(&root.join("f.txt"), &changed);
    (git, root, changed)
}

#[test]
fn stage_one_hunk_of_two() {
    let sandbox = Sandbox::new();
    let (git, root, changed) = two_hunks(&sandbox);
    let diff = file_diff(&git, &root, &request("f.txt", DiffSource::Unstaged)).unwrap();
    assert_eq!(diff.hunks.len(), 2);
    assert!(diff.partial);

    stage_lines(&git, &root, "f.txt", DiffSource::Unstaged, vec![HunkSelection { hunk: 1, lines: None }]);
    let index = String::from_utf8(staged(&sandbox, &root, "f.txt")).unwrap();
    assert!(index.contains("line 29b"), "second hunk staged");
    assert!(index.contains("line 2\n") && !index.contains("line 2 changed"), "first hunk not staged");
    assert_eq!(fs::read_to_string(root.join("f.txt")).unwrap(), changed, "working file untouched");

    // The remaining unstaged diff is the first hunk only.
    let rest = file_diff(&git, &root, &request("f.txt", DiffSource::Unstaged)).unwrap();
    assert_eq!(rest.hunks.len(), 1);
}

#[test]
fn stage_single_lines_and_unstage_a_line() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("f.txt"), "a\nb\nc\nd\n");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "f"]);
    write(&root.join("f.txt"), "a\nB\nc\nD\nE\n");
    let diff = file_diff(&git, &root, &request("f.txt", DiffSource::Unstaged)).unwrap();
    // Find the line indexes of "+D" and "+E" and "-d".
    let lines = &diff.hunks[0].lines;
    let index_of =
        |kind: LineKind, text: &str| lines.iter().position(|l| l.kind == kind && l.text == text).unwrap() as u32;
    let selection = vec![HunkSelection {
        hunk: 0,
        lines: Some(vec![
            index_of(LineKind::Removed, "d"),
            index_of(LineKind::Added, "D"),
            index_of(LineKind::Added, "E"),
        ]),
    }];
    apply_selection(&git, &root, &request("f.txt", DiffSource::Unstaged), &diff.fingerprint, &selection).unwrap();
    assert_eq!(staged(&sandbox, &root, "f.txt"), b"a\nb\nc\nD\nE\n", "only d→D and E staged");

    // Unstage "E" again from the staged diff.
    let staged_diff = file_diff(&git, &root, &request("f.txt", DiffSource::Staged)).unwrap();
    let e = staged_diff.hunks[0].lines.iter().position(|l| l.kind == LineKind::Added && l.text == "E").unwrap() as u32;
    apply_selection(
        &git,
        &root,
        &request("f.txt", DiffSource::Staged),
        &staged_diff.fingerprint,
        &[HunkSelection { hunk: 0, lines: Some(vec![e]) }],
    )
    .unwrap();
    assert_eq!(staged(&sandbox, &root, "f.txt"), b"a\nb\nc\nD\n");
    assert_eq!(fs::read(root.join("f.txt")).unwrap(), b"a\nB\nc\nD\nE\n");
}

#[test]
fn partial_staging_of_an_untracked_file() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("new.txt"), "one\ntwo\nthree\n");
    let diff = file_diff(&git, &root, &request("new.txt", DiffSource::Unstaged)).unwrap();
    assert!(diff.new_file);
    stage_lines(&git, &root, "new.txt", DiffSource::Unstaged, vec![HunkSelection { hunk: 0, lines: Some(vec![0, 1]) }]);
    assert_eq!(staged(&sandbox, &root, "new.txt"), b"one\ntwo\n");
    assert_eq!(fs::read(root.join("new.txt")).unwrap(), b"one\ntwo\nthree\n");
}

#[test]
fn files_without_final_newline_crlf_and_other_encodings() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    fs::write(root.join("nonl.txt"), b"a\nb").unwrap();
    fs::write(root.join("crlf.txt"), b"a\r\nb\r\nc\r\n").unwrap();
    fs::write(root.join("latin1.txt"), b"caf\xe9\nx\n").unwrap();
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "files"]);

    fs::write(root.join("nonl.txt"), b"a\nb\nc").unwrap();
    stage_lines(&git, &root, "nonl.txt", DiffSource::Unstaged, vec![HunkSelection { hunk: 0, lines: None }]);
    assert_eq!(staged(&sandbox, &root, "nonl.txt"), b"a\nb\nc");

    fs::write(root.join("crlf.txt"), b"a\r\nB\r\nc\r\nd\r\n").unwrap();
    let diff = file_diff(&git, &root, &request("crlf.txt", DiffSource::Unstaged)).unwrap();
    let d = diff.hunks[0].lines.iter().position(|l| l.text.starts_with('d')).unwrap() as u32;
    apply_selection(
        &git,
        &root,
        &request("crlf.txt", DiffSource::Unstaged),
        &diff.fingerprint,
        &[HunkSelection { hunk: 0, lines: Some(vec![d]) }],
    )
    .unwrap();
    assert_eq!(staged(&sandbox, &root, "crlf.txt"), b"a\r\nb\r\nc\r\nd\r\n", "CR bytes kept");

    fs::write(root.join("latin1.txt"), b"caf\xe9!\nx\n").unwrap();
    stage_lines(&git, &root, "latin1.txt", DiffSource::Unstaged, vec![HunkSelection { hunk: 0, lines: None }]);
    assert_eq!(staged(&sandbox, &root, "latin1.txt"), b"caf\xe9!\nx\n", "non-UTF-8 bytes kept");
}

#[test]
fn deleted_files_binary_files_and_changed_files() {
    let sandbox = Sandbox::new();
    let (git, root, _) = two_hunks(&sandbox);
    fs::write(root.join("img.bin"), [0u8, 159, 146, 150, 0, 1]).unwrap();
    sandbox.sh(&root, &["add", "img.bin"]);
    sandbox.sh(&root, &["commit", "-qm", "bin"]);
    fs::write(root.join("img.bin"), [0u8, 1, 2, 3, 0, 9]).unwrap();
    let binary = file_diff(&git, &root, &request("img.bin", DiffSource::Unstaged)).unwrap();
    assert!(binary.binary && !binary.partial);
    let err = apply_selection(
        &git,
        &root,
        &request("img.bin", DiffSource::Unstaged),
        &binary.fingerprint,
        &[HunkSelection { hunk: 0, lines: None }],
    );
    assert!(err.is_err());

    // The diff shown is stale: nothing is applied.
    let shown = file_diff(&git, &root, &request("f.txt", DiffSource::Unstaged)).unwrap();
    write(&root.join("f.txt"), &numbered(31));
    let stale = apply_selection(
        &git,
        &root,
        &request("f.txt", DiffSource::Unstaged),
        &shown.fingerprint,
        &[HunkSelection { hunk: 0, lines: None }],
    );
    assert!(stale.is_err());
    assert_eq!(staged(&sandbox, &root, "f.txt"), numbered(30).as_bytes());

    // Part of a deletion: the file stays in the index without the selected lines.
    fs::remove_file(root.join("f.txt")).unwrap();
    let deleted = file_diff(&git, &root, &request("f.txt", DiffSource::Unstaged)).unwrap();
    assert!(deleted.deleted_file);
    stage_lines(&git, &root, "f.txt", DiffSource::Unstaged, vec![HunkSelection { hunk: 0, lines: Some(vec![0]) }]);
    assert_eq!(staged(&sandbox, &root, "f.txt"), numbered(30).replacen("line 1\n", "", 1).as_bytes());
}

#[test]
fn commit_diffs_full_context_and_size_limit() {
    let sandbox = Sandbox::new();
    let (git, root, _) = two_hunks(&sandbox);
    sandbox.sh(&root, &["commit", "-qam", "changes"]);
    let oid = sandbox.sh(&root, &["rev-parse", "HEAD"]).trim().to_owned();
    let source = DiffSource::Commit { oid };
    let diff = file_diff(&git, &root, &request("f.txt", source.clone())).unwrap();
    assert_eq!(diff.hunks.len(), 2);
    assert!(!diff.partial);
    let mut full = request("f.txt", source);
    full.context = gitmamoru_core::git::diff::FULL_CONTEXT;
    let whole = file_diff(&git, &root, &full).unwrap();
    assert_eq!(whole.hunks.len(), 1, "the whole file in one hunk");
    assert_eq!(whole.hunks[0].lines.iter().filter(|l| l.kind == LineKind::Context).count(), 29);

    let big: String = (0..70_000).map(|i| format!("{i}\n")).collect();
    write(&root.join("big.txt"), &big);
    let limited = file_diff(&git, &root, &request("big.txt", DiffSource::Unstaged)).unwrap();
    assert!(limited.too_large && limited.hunks.is_empty());
    let mut forced = request("big.txt", DiffSource::Unstaged);
    forced.force = true;
    assert_eq!(file_diff(&git, &root, &forced).unwrap().hunks[0].lines.len(), 70_000);
}

/// Lines after a last line without a newline must not be joined to it, on
/// whichever side the patch makes.
#[test]
fn selected_lines_after_a_line_without_a_newline() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    let pick = |lines: &[u32]| vec![HunkSelection { hunk: 0, lines: Some(lines.to_vec()) }];
    write(&root.join("f.txt"), "a");
    sandbox.sh(&root, &["add", "."]);
    sandbox.sh(&root, &["commit", "-qm", "f"]);
    // Shown as -a, +a, +b.
    write(&root.join("f.txt"), "a\nb\n");

    stage_lines(&git, &root, "f.txt", DiffSource::Unstaged, pick(&[2]));
    assert_eq!(staged(&sandbox, &root, "f.txt"), b"a\nb\n");

    sandbox.sh(&root, &["reset", "-q"]);
    stage_lines(&git, &root, "f.txt", DiffSource::Unstaged, pick(&[1, 2]));
    assert_eq!(staged(&sandbox, &root, "f.txt"), b"a\na\nb\n");

    sandbox.sh(&root, &["add", "."]);
    stage_lines(&git, &root, "f.txt", DiffSource::Staged, pick(&[0]));
    assert_eq!(staged(&sandbox, &root, "f.txt"), b"a\na\nb\n", "only the removal is taken back");

    sandbox.sh(&root, &["add", "."]);
    stage_lines(&git, &root, "f.txt", DiffSource::Staged, pick(&[0, 1, 2]));
    assert_eq!(staged(&sandbox, &root, "f.txt"), b"a", "all of it ends without a newline again");
}

#[test]
fn names_that_need_quotes_in_a_patch() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    for name in ["a\tb.txt", "quote\".txt", "back\\slash", "trailing ", "new\nline", "1:stage", "ж ж"] {
        write(&root.join(name), "one\n");
        sandbox.sh(&root, &["add", "-A"]);
        sandbox.sh(&root, &["commit", "-qm", "f"]);
        write(&root.join(name), "one\ntwo\nthree\n");
        let first = vec![HunkSelection { hunk: 0, lines: Some(vec![1]) }];
        stage_lines(&git, &root, name, DiffSource::Unstaged, first);
        assert_eq!(sandbox.sh(&root, &["show", &format!(":0:{name}")]), "one\ntwo\n", "{name:?}");
    }
}

#[cfg(unix)]
#[test]
fn a_file_replaced_by_a_link() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    write(&root.join("f"), "one\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "f"]);
    fs::remove_file(root.join("f")).unwrap();
    std::os::unix::fs::symlink("README.md", root.join("f")).unwrap();

    let req = request("f", DiffSource::Unstaged);
    let diff = file_diff(&git, &root, &req).unwrap();
    assert_eq!(diff.hunks.len(), 2, "the old content and the address of the link");
    assert!(!diff.partial && !diff.new_file && !diff.deleted_file);
    assert_eq!((diff.old_mode.as_deref(), diff.new_mode.as_deref()), (Some("100644"), Some("120000")));
    let all = [HunkSelection { hunk: 0, lines: None }];
    assert!(apply_selection(&git, &root, &req, &diff.fingerprint, &all).is_err());
}

#[test]
fn empty_lines_without_a_prefix() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let root = sandbox.repo("r");
    sandbox.sh(&root, &["config", "diff.suppressBlankEmpty", "true"]);
    write(&root.join("f"), "a\n\nb\n\n");
    sandbox.sh(&root, &["add", "-A"]);
    sandbox.sh(&root, &["commit", "-qm", "f"]);
    write(&root.join("f"), "a\n\nB\n\n");
    stage_lines(&git, &root, "f", DiffSource::Unstaged, vec![HunkSelection { hunk: 0, lines: None }]);
    assert_eq!(staged(&sandbox, &root, "f"), b"a\n\nB\n\n");
}
