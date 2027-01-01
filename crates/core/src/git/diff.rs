//! Diffs of single files (DIFF-1..11) and partial staging by hunk or line
//! (STAGE-6..10).
//!
//! The UI shows a parsed diff. To stage part of it, it sends back the indexes
//! of the chosen lines and the fingerprint of the diff it showed; the patch is
//! then built here from a fresh `git diff`, byte for byte, and applied to the
//! index only (`git apply --cached`). If the file changed in between, the
//! fingerprints differ and nothing is applied. Working files are never written.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::staging::validate_path;
use super::{Git, GitError, RunOptions, is_object_id};

/// Diffs larger than this are not parsed unless asked for explicitly.
pub const MAX_DIFF_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_DIFF_LINES: usize = 60_000;
/// Context lines meaning "the whole file".
pub const FULL_CONTEXT: u32 = 1_000_000;

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum DiffSource {
    /// Working tree against the index (unstaged changes); also untracked files.
    Unstaged,
    /// Index against HEAD (staged changes).
    Staged,
    /// A commit against its first parent.
    Commit { oid: String },
    /// Two versions of one file (HIST-4, CMP-4); `from` is `None` for
    /// "nothing" (the file was added), `to` is `None` for the working tree,
    /// `from_path` the file's older name after a rename.
    #[serde(rename_all = "camelCase")]
    Versions { from: Option<String>, to: Option<String>, from_path: Option<String> },
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DiffRequest {
    pub path: String,
    /// The former name of a file moved or renamed by the uncommitted change.
    #[serde(default)]
    #[ts(optional)]
    pub old_path: Option<String>,
    pub source: DiffSource,
    /// Lines of context around changes; `FULL_CONTEXT` shows the whole file.
    pub context: u32,
    pub ignore_whitespace: bool,
    /// Parse even when the diff is larger than the usual limit.
    pub force: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum LineKind {
    Context,
    Added,
    Removed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DiffLine {
    pub kind: LineKind,
    pub old: Option<u32>,
    pub new: Option<u32>,
    /// The line without its +/-/space prefix; invalid UTF-8 is replaced.
    pub text: String,
    /// Git's "\ No newline at end of file" follows this line.
    pub no_newline: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Hunk {
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    /// Text after the second `@@`, usually the enclosing function.
    pub section: String,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FileDiff {
    pub path: String,
    pub old_path: Option<String>,
    pub binary: bool,
    pub new_file: bool,
    pub deleted_file: bool,
    pub old_mode: Option<String>,
    pub new_mode: Option<String>,
    pub hunks: Vec<Hunk>,
    /// The diff was not parsed because it is too large (see `force`).
    pub too_large: bool,
    #[ts(type = "number")]
    pub size: u64,
    /// Identifies this exact diff; sent back when staging parts of it.
    pub fingerprint: String,
    /// Hunks and lines can be staged or unstaged separately (text, no rename).
    pub partial: bool,
}

/// One diffed file in Git's raw output: header lines and hunks, as bytes.
#[derive(Debug, Clone, Default)]
struct RawDiff {
    header: Vec<Vec<u8>>,
    hunks: Vec<RawHunk>,
}

#[derive(Debug, Clone)]
struct RawHunk {
    old_start: u32,
    old_lines: u32,
    new_start: u32,
    new_lines: u32,
    section: Vec<u8>,
    /// Lines including their prefix byte (' ', '+', '-', '\\'), without newline.
    lines: Vec<Vec<u8>>,
}

fn parse_range(text: &str) -> Option<(u32, u32)> {
    match text.split_once(',') {
        Some((start, count)) => Some((start.parse().ok()?, count.parse().ok()?)),
        None => Some((text.parse().ok()?, 1)),
    }
}

/// Parses `@@ -a,b +c,d @@ section`.
fn parse_hunk_header(line: &[u8]) -> Option<RawHunk> {
    let text = std::str::from_utf8(line.get(3..)?).ok()?;
    let (ranges, section) = text.split_once(" @@").unwrap_or((text, ""));
    let mut parts = ranges.split(' ');
    let (old_start, old_lines) = parse_range(parts.next()?.strip_prefix('-')?)?;
    let (new_start, new_lines) = parse_range(parts.next()?.strip_prefix('+')?)?;
    Some(RawHunk {
        old_start,
        old_lines,
        new_start,
        new_lines,
        section: section.trim_start().as_bytes().to_vec(),
        lines: Vec::new(),
    })
}

fn parse_raw(output: &[u8]) -> Result<RawDiff, GitError> {
    let mut diff = RawDiff::default();
    let mut lines = output.split(|b| *b == b'\n').peekable();
    let mut in_header = true;
    while let Some(line) = lines.next() {
        if line.is_empty() && lines.peek().is_none() {
            break;
        }
        // Only a header can start so: lines of a hunk have a prefix. A file
        // that became a link, or the other way round, comes as two parts: the
        // old one deleted, the new one added.
        if line.starts_with(b"diff --git ") {
            in_header = true;
        }
        if line.starts_with(b"@@ ") {
            in_header = false;
            diff.hunks.push(parse_hunk_header(line).ok_or(GitError::Unexpected("hunk header"))?);
        } else if let Some(hunk) = diff.hunks.last_mut().filter(|_| !in_header) {
            match line.first() {
                Some(b' ' | b'+' | b'-' | b'\\') => hunk.lines.push(line.to_vec()),
                // An empty line that did not change, with `diff.suppressBlankEmpty`.
                None => hunk.lines.push(b" ".to_vec()),
                _ => return Err(GitError::Unexpected("diff line")),
            }
        } else {
            diff.header.push(line.to_vec());
        }
    }
    Ok(diff)
}

/// Whether the file changed between a file and a link (or a submodule).
fn changes_type(header: &[Vec<u8>]) -> bool {
    header.iter().filter(|l| l.starts_with(b"diff --git ")).count() > 1
}

fn header_value<'a>(header: &'a [Vec<u8>], prefix: &str) -> Option<&'a [u8]> {
    header.iter().find_map(|l| l.strip_prefix(prefix.as_bytes()))
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

fn to_file_diff(request: &DiffRequest, raw: &RawDiff, size: usize, fingerprint: String) -> FileDiff {
    let header = &raw.header;
    let binary = header.iter().any(|l| l.starts_with(b"Binary files ") || l.starts_with(b"GIT binary patch"));
    let old_path = header_value(header, "rename from ").map(text).or_else(|| match request.source {
        DiffSource::Unstaged => request.old_path.clone(),
        _ => None,
    });
    let hunks = raw
        .hunks
        .iter()
        .map(|hunk| {
            let (mut old, mut new) = (hunk.old_start, hunk.new_start);
            let mut lines: Vec<DiffLine> = Vec::with_capacity(hunk.lines.len());
            for line in &hunk.lines {
                let (prefix, body) = (line[0], text(&line[1..]));
                let kind = match prefix {
                    b'+' => LineKind::Added,
                    b'-' => LineKind::Removed,
                    b' ' => LineKind::Context,
                    _ => {
                        if let Some(last) = lines.last_mut() {
                            last.no_newline = true;
                        }
                        continue;
                    }
                };
                let (o, n) = match kind {
                    LineKind::Context => (Some(old), Some(new)),
                    LineKind::Removed => (Some(old), None),
                    LineKind::Added => (None, Some(new)),
                };
                old += u32::from(kind != LineKind::Added);
                new += u32::from(kind != LineKind::Removed);
                lines.push(DiffLine { kind, old: o, new: n, text: body, no_newline: false });
            }
            Hunk {
                old_start: hunk.old_start,
                old_lines: hunk.old_lines,
                new_start: hunk.new_start,
                new_lines: hunk.new_lines,
                section: text(&hunk.section),
                lines,
            }
        })
        .collect();
    let retyped = changes_type(header);
    let mode = |prefixes: [&str; 2]| {
        prefixes.iter().take(if retyped { 2 } else { 1 }).find_map(|p| header_value(header, p)).map(text)
    };
    let partial = !binary
        && !retyped
        && old_path.is_none()
        && matches!(request.source, DiffSource::Unstaged | DiffSource::Staged);
    FileDiff {
        path: request.path.clone(),
        old_path,
        binary,
        new_file: !retyped && header.iter().any(|l| l.starts_with(b"new file mode")),
        deleted_file: !retyped && header.iter().any(|l| l.starts_with(b"deleted file mode")),
        old_mode: mode(["old mode ", "deleted file mode "]),
        new_mode: mode(["new mode ", "new file mode "]),
        hunks,
        too_large: false,
        size: size as u64,
        fingerprint,
        partial,
    }
}

fn is_untracked(git: &Git, root: &Path, path: &str) -> Result<bool, GitError> {
    let output = git.run(root, ["ls-files", "-z", "--others", "--exclude-standard", "--", path])?;
    Ok(!output.stdout.is_empty())
}

/// Raw `git diff` output for one file.
fn raw_output(git: &Git, root: &Path, request: &DiffRequest) -> Result<Vec<u8>, GitError> {
    validate_path(&request.path)?;
    if let Some(old) = &request.old_path {
        validate_path(old)?;
    }
    let context = format!("-U{}", request.context.min(FULL_CONTEXT));
    let mut args: Vec<String> = Vec::new();
    let mut ok: &[i32] = &[0];
    let mut blobs = false;
    let mut extra: Option<String> = None;
    match &request.source {
        // A file moved in the working tree, against its content under the old
        // name; the new one may be unknown to the index.
        DiffSource::Unstaged if request.old_path.is_some() => {
            let old = request.old_path.as_deref().unwrap_or_default();
            args.extend(["diff".into(), format!(":0:{old}")]);
        }
        DiffSource::Unstaged if is_untracked(git, root, &request.path)? => {
            args.extend(["diff".into(), "--no-index".into()]);
            ok = &[0, 1];
        }
        DiffSource::Unstaged => args.push("diff".into()),
        DiffSource::Staged => {
            args.extend(["diff".into(), "--cached".into(), "-M".into()]);
            // Git pairs the two names only when it is asked about both.
            extra = request.old_path.clone();
        }
        DiffSource::Commit { oid } => {
            if !is_object_id(oid) {
                return Err(GitError::InvalidInput("invalid commit id"));
            }
            args.extend(
                ["diff-tree", "-p", "--no-commit-id", "--root", "-M", "--diff-merges=first-parent"].map(String::from),
            );
            args.push(oid.clone());
        }
        DiffSource::Versions { from, to, from_path } => {
            if from.iter().chain(to.iter()).any(|id| !is_object_id(id)) {
                return Err(GitError::InvalidInput("invalid commit id"));
            }
            if let Some(path) = from_path {
                validate_path(path)?;
            }
            let renamed = from_path.as_ref().filter(|old| *old != &request.path);
            match (from, to, renamed) {
                // Different names: compare the two versions directly, so Git
                // does not need to detect the rename (it may not, when the
                // file changed a lot in between).
                (Some(from), Some(to), Some(old)) => {
                    blobs = true;
                    args.extend(["diff".into(), format!("{from}:{old}"), format!("{to}:{}", request.path)]);
                }
                (Some(from), Some(to), None) => args.extend(["diff".into(), from.clone(), to.clone()]),
                (None, Some(to), _) => args.extend(["diff-tree".into(), "-p".into(), "--root".into(), to.clone()]),
                // A commit against the working tree file; a rename is paired
                // by Git when both names are given.
                (Some(from), None, _) => {
                    args.extend(["diff".into(), "-M".into(), from.clone()]);
                    extra = renamed.cloned();
                }
                (None, None, _) => return Err(GitError::InvalidInput("nothing to compare")),
            }
        }
    }
    args.extend(
        ["--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/"].map(String::from),
    );
    args.push(context);
    if request.ignore_whitespace {
        args.push("--ignore-all-space".into());
    }
    if blobs {
        let output = git.run_with(root, args, RunOptions::read())?;
        return Ok(output.stdout);
    }
    args.push("--".into());
    if ok.len() > 1 {
        args.push("/dev/null".into());
    }
    args.extend(extra);
    args.push(request.path.clone());
    let output = git.run_with(root, args, RunOptions::read().ok_codes(ok))?;
    Ok(output.stdout)
}

fn fingerprint(raw: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    raw.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// The diff of one file, parsed for display.
pub fn file_diff(git: &Git, root: &Path, request: &DiffRequest) -> Result<FileDiff, GitError> {
    let raw = raw_output(git, root, request)?;
    let lines = raw.iter().filter(|b| **b == b'\n').count();
    if !request.force && (raw.len() > MAX_DIFF_BYTES || lines > MAX_DIFF_LINES) {
        let mut empty = to_file_diff(request, &RawDiff::default(), raw.len(), fingerprint(&raw));
        empty.too_large = true;
        empty.partial = false;
        return Ok(empty);
    }
    let parsed = parse_raw(&raw)?;
    let mut diff = to_file_diff(request, &parsed, raw.len(), fingerprint(&raw));
    // Two versions under different names are a rename, whatever Git detects.
    if let DiffSource::Versions { from: Some(_), from_path: Some(old), .. } = &request.source
        && old != &request.path
        && diff.old_path.is_none()
    {
        diff.old_path = Some(old.clone());
    }
    Ok(diff)
}

/// Lines chosen in one hunk, by index into `Hunk::lines` (context lines are ignored).
#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export)]
pub struct HunkSelection {
    pub hunk: u32,
    /// `None` takes every changed line of the hunk.
    pub lines: Option<Vec<u32>>,
}

/// A name in the header of a patch, quoted as Git does when it has to be: a
/// plain name ends at the first tab.
fn patch_name(side: &str, path: &str) -> String {
    if !path.contains(|c: char| c.is_ascii_control() || matches!(c, '"' | '\\' | ' ')) {
        return format!("{side}{path}");
    }
    let mut quoted = format!("\"{side}");
    for c in path.chars() {
        match c {
            '"' | '\\' => quoted.extend(['\\', c]),
            c if c.is_ascii_control() => quoted.push_str(&format!("\\{:03o}", u32::from(c))),
            c => quoted.push(c),
        }
    }
    quoted.push('"');
    quoted
}

/// Builds a patch with only the selected changes of `raw`.
///
/// `reverse = false` (staging): the patch applies to the index, whose content
/// is the old side, so unselected removals stay as context and unselected
/// additions are left out. `reverse = true` (unstaging): the patch is applied
/// in reverse to the index, whose content is the new side, so unselected
/// additions stay as context and unselected removals are left out.
fn build_patch(path: &str, raw: &RawDiff, selection: &[HunkSelection], reverse: bool) -> Option<Vec<u8>> {
    let (a, b) = (patch_name("a/", path), patch_name("b/", path));
    let mut patch = format!("diff --git {a} {b}\n--- {a}\n+++ {b}\n").into_bytes();
    let mut delta: i64 = 0;
    let mut any = false;
    for (index, hunk) in raw.hunks.iter().enumerate() {
        let Some(chosen) = selection.iter().find(|s| s.hunk as usize == index) else { continue };
        // Indexes count displayed lines, which skip the "\ No newline" markers.
        let mut shown = 0_u32;
        let mut body: Vec<Vec<u8>> = Vec::new();
        let mut last_kept = false;
        let (mut old_count, mut new_count, mut changes) = (0_u32, 0_u32, 0_u32);
        // Where a "\ No newline" marker of the old side went.
        let mut open_end: Option<usize> = None;
        for line in &hunk.lines {
            let prefix = line[0];
            if prefix == b'\\' {
                if last_kept {
                    open_end = Some(body.len());
                    body.push(line.clone());
                }
                continue;
            }
            let selected = prefix == b' ' || chosen.lines.as_ref().is_none_or(|l| l.contains(&shown));
            shown += 1;
            let (keep, as_context) = match (prefix, selected, reverse) {
                (b' ', _, _) => (true, true),
                (_, true, _) => (true, false),
                (b'-', false, false) | (b'+', false, true) => (true, true),
                _ => (false, false),
            };
            last_kept = keep;
            if !keep {
                continue;
            }
            // A line follows the one without a newline, on the side the patch
            // makes: that one needs its newline, or both would become one line.
            if let Some(marker) = open_end.take_if(|_| !reverse || as_context) {
                if reverse {
                    body.remove(marker);
                } else if body[marker - 1][0] == b' ' {
                    let mut ended = body[marker - 1].clone();
                    body[marker - 1][0] = b'-';
                    ended[0] = b'+';
                    body.insert(marker + 1, ended);
                }
            }
            if as_context {
                let mut context = line.clone();
                context[0] = b' ';
                body.push(context);
                old_count += 1;
                new_count += 1;
            } else {
                body.push(line.clone());
                changes += 1;
                if prefix == b'-' {
                    old_count += 1;
                } else {
                    new_count += 1;
                }
            }
        }
        if changes == 0 {
            continue;
        }
        any = true;
        // Git numbers an empty side by the line before it, hence the ±1.
        let old_start = hunk.old_start;
        let mut new_start = i64::from(old_start) + delta;
        if old_count == 0 {
            new_start += 1;
        }
        if new_count == 0 {
            new_start -= 1;
        }
        patch.extend(format!("@@ -{old_start},{old_count} +{},{new_count} @@\n", new_start.max(0)).into_bytes());
        for line in body {
            patch.extend(line);
            patch.push(b'\n');
        }
        delta += i64::from(new_count) - i64::from(old_count);
    }
    any.then_some(patch)
}

/// Stages (or, for a staged diff, unstages) the selected parts of a file.
/// `fingerprint` must be the one of the diff the selection refers to.
pub fn apply_selection(
    git: &Git,
    root: &Path,
    request: &DiffRequest,
    fingerprint_shown: &str,
    selection: &[HunkSelection],
) -> Result<(), GitError> {
    let reverse = match request.source {
        DiffSource::Unstaged => false,
        DiffSource::Staged => true,
        DiffSource::Commit { .. } | DiffSource::Versions { .. } => {
            return Err(GitError::InvalidInput("commits cannot be staged"));
        }
    };
    if request.ignore_whitespace {
        return Err(GitError::InvalidInput("turn off ignoring whitespace to stage parts of a file"));
    }
    // An untracked file first gets an empty index entry (intent to add), so
    // its lines can be staged like those of any tracked file.
    let untracked = request.source == DiffSource::Unstaged && is_untracked(git, root, &request.path)?;
    let raw_bytes = raw_output(git, root, request)?;
    if fingerprint(&raw_bytes) != fingerprint_shown {
        return Err(GitError::InvalidInput("the file changed; look at the diff again before staging"));
    }
    let raw = parse_raw(&raw_bytes)?;
    if request.old_path.is_some()
        || changes_type(&raw.header)
        || raw.header.iter().any(|l| l.starts_with(b"Binary files ") || l.starts_with(b"rename from "))
    {
        return Err(GitError::InvalidInput("binary, renamed and replaced files can only be staged as a whole"));
    }
    if untracked {
        git.run_with(root, ["add", "-N", "--", request.path.as_str()], RunOptions::write())?;
    }
    let Some(patch) = build_patch(&request.path, &raw, selection, reverse) else {
        return Err(GitError::InvalidInput("no changed line selected"));
    };
    let mut args = vec!["apply", "--cached", "--whitespace=nowarn"];
    if reverse {
        args.push("--reverse");
    }
    let mut check = args.clone();
    check.push("--check");
    if let Err(err) = git.run_with(root, check, RunOptions::read().input(&patch)) {
        if untracked {
            // Leave the index as it was.
            let _ = git.run_with(root, ["rm", "--cached", "-q", "--", request.path.as_str()], RunOptions::write());
        }
        return Err(err);
    }
    git.run_with(root, args, RunOptions::write().input(&patch))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const DIFF: &str = "diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1,4 +1,4 @@ fn main\n a\n-b\n+B\n c\n-d\n+D\n@@ -10,2 +10,3 @@\n x\n+y\n z\n";

    fn request() -> DiffRequest {
        DiffRequest {
            path: "f".into(),
            old_path: None,
            source: DiffSource::Unstaged,
            context: 3,
            ignore_whitespace: false,
            force: false,
        }
    }

    #[test]
    fn parses_hunks_line_numbers_and_markers() {
        let raw = parse_raw(DIFF.as_bytes()).unwrap();
        let diff = to_file_diff(&request(), &raw, DIFF.len(), "x".into());
        assert_eq!(diff.hunks.len(), 2);
        let first = &diff.hunks[0];
        assert_eq!(first.section, "fn main");
        assert_eq!((first.lines[1].kind, first.lines[1].old, first.lines[1].new), (LineKind::Removed, Some(2), None));
        assert_eq!((first.lines[2].kind, first.lines[2].old, first.lines[2].new), (LineKind::Added, None, Some(2)));
        assert_eq!(diff.hunks[1].lines[1].new, Some(11));
        assert!(diff.partial);

        let nonl = "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n";
        let diff = to_file_diff(&request(), &parse_raw(nonl.as_bytes()).unwrap(), 0, "x".into());
        assert!(diff.hunks[0].lines[0].no_newline);
        assert!(!diff.hunks[0].lines[1].no_newline);
    }

    #[test]
    fn detects_binary_renames_and_modes() {
        let binary = "diff --git a/i.png b/i.png\nindex 1..2 100644\nBinary files a/i.png and b/i.png differ\n";
        let diff = to_file_diff(&request(), &parse_raw(binary.as_bytes()).unwrap(), 0, "x".into());
        assert!(diff.binary && !diff.partial);
        let rename =
            "diff --git a/o b/n\nsimilarity index 90%\nrename from o\nrename to n\nold mode 100644\nnew mode 100755\n";
        let diff = to_file_diff(&request(), &parse_raw(rename.as_bytes()).unwrap(), 0, "x".into());
        assert_eq!(diff.old_path.as_deref(), Some("o"));
        assert_eq!(diff.new_mode.as_deref(), Some("100755"));
        assert!(!diff.partial);
    }

    fn patch(selection: &[HunkSelection], reverse: bool) -> String {
        String::from_utf8(build_patch("f", &parse_raw(DIFF.as_bytes()).unwrap(), selection, reverse).unwrap()).unwrap()
    }

    #[test]
    fn whole_hunk_keeps_its_lines() {
        let p = patch(&[HunkSelection { hunk: 1, lines: None }], false);
        assert_eq!(p, "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -10,2 +10,3 @@\n x\n+y\n z\n");
    }

    #[test]
    fn staging_single_lines_turns_other_removals_into_context() {
        // Lines of hunk 0: 0 " a", 1 "-b", 2 "+B", 3 " c", 4 "-d", 5 "+D".
        let p = patch(&[HunkSelection { hunk: 0, lines: Some(vec![1, 2]) }], false);
        assert_eq!(p, "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,4 +1,4 @@\n a\n-b\n+B\n c\n d\n");
        let only_removal = patch(&[HunkSelection { hunk: 0, lines: Some(vec![4]) }], false);
        assert!(only_removal.contains("@@ -1,4 +1,3 @@\n a\n b\n c\n-d\n"), "{only_removal}");
    }

    #[test]
    fn unstaging_single_lines_turns_other_additions_into_context() {
        let p = patch(&[HunkSelection { hunk: 0, lines: Some(vec![4, 5]) }], true);
        // Unselected "-b" is not in the index (dropped), unselected "+B" is (context).
        assert_eq!(p, "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,4 +1,4 @@\n a\n B\n c\n-d\n+D\n");
    }

    #[test]
    fn later_hunks_are_shifted_by_earlier_ones() {
        let p =
            patch(&[HunkSelection { hunk: 0, lines: Some(vec![5]) }, HunkSelection { hunk: 1, lines: None }], false);
        // Hunk 0 adds one line (D) and removes nothing, so hunk 1 starts one line later on the new side.
        assert!(p.contains("@@ -1,4 +1,5 @@"), "{p}");
        assert!(p.contains("@@ -10,2 +11,3 @@"), "{p}");
    }

    #[test]
    fn nothing_selected_gives_no_patch() {
        assert!(
            build_patch(
                "f",
                &parse_raw(DIFF.as_bytes()).unwrap(),
                &[HunkSelection { hunk: 0, lines: Some(vec![0, 3]) }],
                false
            )
            .is_none()
        );
    }
}
