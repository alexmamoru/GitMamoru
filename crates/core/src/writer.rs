//! Writing with the user's own agent (AIW-1..6): a commit message, a merge
//! request's title and description, or an explanation of changes. The
//! application gathers the changes, adds the user's instructions and runs the
//! agent program the user chose (e.g. `claude -p`) with the request on its
//! standard input; the answer is read from its output. The application itself
//! talks to no AI service.

use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::{AppError, ErrorCode};
use crate::git::profile::ProfileEnv;
use crate::git::{Git, GitError, RunOptions, is_object_id};
use crate::platform::login_shell;
use crate::security::redact::redact;

/// What the agent is asked to write.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum WriteTask {
    /// A message for the staged changes (or the last commit's, when amending
    /// with nothing staged).
    Commit { amend: bool },
    /// Title and description of a merge request from `source` into `target`.
    MergeRequest { source: String, target: String },
    /// An explanation of a commit (or stash).
    Explain { oid: String },
    /// Resolutions of the conflicts of a file (AIW-7), one per conflict.
    #[serde(rename_all = "camelCase")]
    Resolve { file: String, ours_label: String, theirs_label: String, conflicts: Vec<ConflictPart> },
}

/// One conflict of a file, with the lines around it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ConflictPart {
    pub before: String,
    pub ours: String,
    /// The common ancestor's lines (diff3 style), when Git wrote them.
    pub base: Option<String>,
    pub theirs: String,
    pub after: String,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WriteRequest {
    pub task: WriteTask,
    /// The agent's command line, run by the login shell.
    pub command: String,
    /// Instructions for every kind of writing.
    pub global: String,
    /// Instructions for this kind.
    pub instructions: String,
    /// Files with more changed lines than this are given by name only; 0: no limit.
    #[serde(default)]
    pub max_file_lines: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Written {
    /// The first line (a title), empty for explanations.
    pub title: String,
    /// The rest; the whole answer for explanations.
    pub body: String,
    /// For conflicts: the text replacing each conflict, in order.
    pub parts: Vec<String>,
}

/// The changes given to the agent are cut beyond this size.
const MAX_CONTEXT: usize = 100_000;
/// The agent is stopped after this long.
const TIMEOUT: Duration = Duration::from_secs(300);

fn git_text(git: &Git, root: &Path, args: &[&str]) -> Result<String, GitError> {
    let output = git.run_with(root, args, RunOptions::read())?;
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn cut(mut text: String, limit: usize) -> String {
    if text.len() > limit {
        let mut end = limit;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
        text.push_str("\n[… the rest of the changes is left out]\n");
    }
    text
}

/// A branch or other name the user picked, as a commit id: the name itself,
/// else a remote-tracking branch of that name.
fn resolve(git: &Git, root: &Path, name: &str) -> Result<String, AppError> {
    if name.is_empty() || name.starts_with('-') || name.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(AppError::new(ErrorCode::InvalidInput, "The branch name is not valid."));
    }
    let spec = format!("{name}^{{commit}}");
    let found =
        git.run_with(root, ["rev-parse", "--verify", "--quiet", &spec], RunOptions::read().ok_codes(&[0, 1]))?;
    let oid = String::from_utf8_lossy(&found.stdout).trim().to_owned();
    if found.code == 0 && is_object_id(&oid) {
        return Ok(oid);
    }
    let pattern = format!("refs/remotes/*/{name}");
    let remote = git_text(git, root, &["for-each-ref", "--count=1", "--format=%(objectname)", &pattern])?;
    let oid = remote.trim().to_owned();
    if is_object_id(&oid) {
        return Ok(oid);
    }
    Err(AppError::new(ErrorCode::NotFound, format!("The branch {name} was not found.")))
}

/// Extensions of images and other files whose changes mean nothing as text.
const NAME_ONLY_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "icns", "tif", "tiff", "svg", "psd", "ai", "eps",
    "heic", "pdf", "woff", "woff2", "ttf", "otf", "eot", "mp3", "mp4", "webm", "ogg", "wav", "mov", "zip", "gz", "tgz",
    "bz2", "xz", "7z", "rar", "jar", "exe", "dll", "so", "dylib", "bin", "wasm", "pyc", "class", "sqlite", "db",
];

/// Why a file's changes are given by name only.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Left {
    Binary,
    Image,
    Large(u64),
}

/// The files of `git <command> --numstat -z` whose content is left out.
fn left_out(numstat: &[u8], max_lines: u32) -> Vec<(String, Left)> {
    let mut found = Vec::new();
    let mut fields = numstat.split(|b| *b == 0);
    while let Some(record) = fields.next() {
        if record.is_empty() {
            continue;
        }
        let text = String::from_utf8_lossy(record);
        let mut parts = text.splitn(3, '\t');
        let (Some(added), Some(deleted), Some(path)) = (parts.next(), parts.next(), parts.next()) else { continue };
        // A rename: the path is empty and the old and new names follow.
        let path = if path.is_empty() {
            let _old = fields.next();
            fields.next().map(|p| String::from_utf8_lossy(p).into_owned()).unwrap_or_default()
        } else {
            path.to_owned()
        };
        if path.is_empty() {
            continue;
        }
        let extension = path.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
        let reason = if NAME_ONLY_EXTENSIONS.contains(&extension.as_str()) {
            Some(Left::Image)
        } else if added == "-" || deleted == "-" {
            Some(Left::Binary)
        } else {
            let lines = added.parse::<u64>().unwrap_or(0) + deleted.parse::<u64>().unwrap_or(0);
            (max_lines > 0 && lines > u64::from(max_lines)).then_some(Left::Large(lines))
        };
        if let Some(reason) = reason {
            found.push((path, reason));
        }
    }
    found
}

/// The changes of `git <command>` (e.g. `diff --cached`): the list of all
/// changed files, then the diff without images, binary files and files with
/// more than `max_lines` changed lines, which are named at the end.
fn changes(git: &Git, root: &Path, command: &[&str], max_lines: u32) -> Result<String, AppError> {
    let with =
        |extra: &[&str]| -> Vec<String> { command.iter().chain(extra.iter()).map(|s| (*s).to_owned()).collect() };
    let numstat = git.run_with(root, with(&["--numstat", "-z", "-M"]), RunOptions::read())?;
    let stat = git.run_with(root, with(&["--stat=200", "-M"]), RunOptions::read())?;
    let stat = String::from_utf8_lossy(&stat.stdout).into_owned();
    if stat.trim().is_empty() {
        return Ok(String::new());
    }
    let left = left_out(&numstat.stdout, max_lines);
    let mut args = with(&["-p", "-M", "--", "."]);
    args.extend(left.iter().map(|(path, _)| format!(":(exclude,literal){path}")));
    // The runner makes pathspecs literal; the exclusions need their magic.
    let env = [("GIT_LITERAL_PATHSPECS", "0".to_owned())];
    let diff = git.run_with(root, &args, RunOptions::read().env(&env))?;
    let mut text = format!("{stat}\n{}", String::from_utf8_lossy(&diff.stdout));
    if !left.is_empty() {
        text.push_str("\nChanged files given by name only (their content is left out):\n");
        for (path, reason) in &left {
            let why = match reason {
                Left::Binary => "binary".to_owned(),
                Left::Image => "image or binary type".to_owned(),
                Left::Large(lines) => format!("{lines} changed lines"),
            };
            text.push_str(&format!("- {path} ({why})\n"));
        }
    }
    Ok(text)
}

/// The changes the agent writes about, as text. Files with more than
/// `max_lines` changed lines (0: no limit), images and binary files are given
/// by name only.
pub fn context(git: &Git, root: &Path, task: &WriteTask, max_lines: u32) -> Result<String, AppError> {
    match task {
        WriteTask::Commit { amend } => {
            let branch = git_text(git, root, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_default();
            let recent = git_text(git, root, &["log", "-10", "--format=%s"]).unwrap_or_default();
            let mut diff = changes(git, root, &["diff", "--cached"], max_lines)?;
            if diff.trim().is_empty() && *amend {
                diff = changes(git, root, &["show", "--format=", "--diff-merges=first-parent", "HEAD"], max_lines)?;
            }
            if diff.trim().is_empty() {
                return Err(AppError::new(ErrorCode::InvalidInput, "Stage the changes to write a message for."));
            }
            Ok(format!(
                "Current branch: {}\n\nRecent commit titles (for the style):\n{}\nChanges (git diff):\n{}",
                branch.trim(),
                recent,
                cut(diff, MAX_CONTEXT)
            ))
        }
        WriteTask::MergeRequest { source, target } => {
            let source_id = resolve(git, root, source)?;
            let target_id = resolve(git, root, target)?;
            let range = format!("{target_id}..{source_id}");
            let commits = git_text(git, root, &["log", "-50", "--format=- %s%n%w(0,2,2)%b", &range])?;
            let three_dot = format!("{target_id}...{source_id}");
            let diff = changes(git, root, &["diff", &three_dot], max_lines)?;
            if commits.trim().is_empty() && diff.trim().is_empty() {
                return Err(AppError::new(ErrorCode::InvalidInput, "The branch has no changes for the target."));
            }
            Ok(format!(
                "Merge request from {source} into {target}.\n\nCommits:\n{}\nChanges (git diff):\n{}",
                cut(commits, MAX_CONTEXT / 4),
                cut(diff, MAX_CONTEXT)
            ))
        }
        WriteTask::Explain { oid } => {
            if !is_object_id(oid) {
                return Err(AppError::new(ErrorCode::InvalidInput, "Invalid commit id."));
            }
            let header = git_text(git, root, &["show", "-s", "--format=fuller", oid])?;
            let diff = changes(git, root, &["show", "--format=", "--diff-merges=first-parent", oid], max_lines)?;
            Ok(format!("The commit (git show):\n{header}\n{}", cut(diff, MAX_CONTEXT)))
        }
        WriteTask::Resolve { file, ours_label, theirs_label, conflicts } => {
            if conflicts.is_empty() {
                return Err(AppError::new(ErrorCode::InvalidInput, "The file has no conflict left."));
            }
            let fenced = |text: &str| {
                format!("```\n{}{}```\n", text, if text.ends_with('\n') || text.is_empty() { "" } else { "\n" })
            };
            let mut text =
                format!("File: {file}\nCurrent side (ours): {ours_label}\nIncoming side (theirs): {theirs_label}\n");
            for (i, part) in conflicts.iter().enumerate() {
                text.push_str(&format!(
                    "\n=== CONFLICT {} ===\nLines before (unchanged):\n{}",
                    i + 1,
                    fenced(&part.before)
                ));
                text.push_str(&format!("Current side (ours):\n{}", fenced(&part.ours)));
                if let Some(base) = &part.base {
                    text.push_str(&format!("Common ancestor (base):\n{}", fenced(base)));
                }
                text.push_str(&format!("Incoming side (theirs):\n{}", fenced(&part.theirs)));
                text.push_str(&format!("Lines after (unchanged):\n{}", fenced(&part.after)));
            }
            if text.len() > MAX_CONTEXT * 2 {
                return Err(AppError::new(
                    ErrorCode::InvalidInput,
                    "The conflicts of this file are too large to give to the agent.",
                ));
            }
            Ok(text)
        }
    }
}

/// The text replacing each conflict, from an answer with one
/// `=== RESOLUTION n ===` line before each.
pub fn parse_resolutions(answer: &str, expected: usize) -> Result<Vec<String>, AppError> {
    let mut parts: Vec<Option<String>> = vec![None; expected];
    let mut current: Option<usize> = None;
    let mut lines: Vec<&str> = Vec::new();
    let flush = |current: Option<usize>, lines: &mut Vec<&str>, parts: &mut Vec<Option<String>>| {
        if let Some(i) = current {
            // Code fences around a resolution are not part of it.
            while lines.last().is_some_and(|l| l.trim().is_empty()) {
                lines.pop();
            }
            if lines.first().is_some_and(|l| l.trim_start().starts_with("```")) {
                lines.remove(0);
                if lines.last().is_some_and(|l| l.trim() == "```") {
                    lines.pop();
                }
            }
            let mut text = lines.join("\n");
            if !text.is_empty() {
                text.push('\n');
            }
            if let Some(slot) = parts.get_mut(i) {
                *slot = Some(text);
            }
        }
        lines.clear();
    };
    for line in answer.lines() {
        let marker = line.trim().strip_prefix("=== RESOLUTION ").and_then(|r| r.strip_suffix(" ==="));
        if let Some(number) = marker.and_then(|n| n.trim().parse::<usize>().ok()) {
            flush(current, &mut lines, &mut parts);
            current = number.checked_sub(1);
            continue;
        }
        if current.is_some() {
            if lines.is_empty() && line.trim().is_empty() {
                continue;
            }
            lines.push(line);
        }
    }
    flush(current, &mut lines, &mut parts);
    let missing = parts.iter().filter(|p| p.is_none()).count();
    if missing > 0 {
        return Err(AppError::internal(format!(
            "The agent's answer has no resolution for {missing} of the {expected} conflicts."
        ))
        .with_detail(redact(&answer.chars().take(4000).collect::<String>()).into_owned()));
    }
    Ok(parts.into_iter().flatten().collect())
}

/// The whole request sent to the agent.
pub fn prompt(task: &WriteTask, global: &str, instructions: &str, context: &str) -> String {
    let (what, form) = match task {
        WriteTask::Commit { .. } => (
            "a Git commit message for the changes below",
            "Answer with the message only, in this form: the first line is the commit title, at \
             most 72 characters (about 50 is best), a short summary, not a list of everything; \
             then an empty line; then the description: what changed and why, in short lines or \
             a bullet list (unless the instructions below say to write no description).",
        ),
        WriteTask::MergeRequest { .. } => (
            "the title and description of a merge request (pull request) for the changes below",
            "Answer with these only, in this form: the first line is the title, at most 100 \
             characters; then an empty line; then the description in Markdown.",
        ),
        WriteTask::Explain { .. } => (
            "an explanation of the commit below for a developer",
            "Answer with the explanation only; Markdown is allowed.",
        ),
        WriteTask::Resolve { .. } => (
            "the resolution of each merge conflict below",
            "For each conflict, in order, write a line `=== RESOLUTION n ===` (n is the \
             conflict's number), then the exact lines that replace the conflict: the merged \
             code, keeping the intent of both sides where they are compatible, with the \
             file's indentation. Do not repeat the lines before or after, do not write \
             conflict markers, and do not explain.",
        ),
    };
    let mut text = format!(
        "Write {what}.\n{form} No introduction, no closing remarks, no code fences around the \
         answer. Do not run tools or change files: everything needed is below.\n"
    );
    let rules: Vec<&str> = [global.trim(), instructions.trim()].into_iter().filter(|r| !r.is_empty()).collect();
    if !rules.is_empty() {
        text.push_str("\nFollow these instructions:\n");
        for rule in rules {
            text.push_str(rule);
            text.push('\n');
        }
    }
    text.push('\n');
    text.push_str(context);
    text
}

/// The agent's answer as a title and a body (explanations: body only).
pub fn parse(task: &WriteTask, answer: &str) -> Written {
    let mut text = answer.trim();
    // A whole answer in a code fence.
    if let Some(inner) = text.strip_prefix("```") {
        let inner = inner.split_once('\n').map_or("", |(_, rest)| rest);
        text = inner.trim_end().strip_suffix("```").unwrap_or(inner).trim();
    }
    if matches!(task, WriteTask::Explain { .. }) {
        return Written { title: String::new(), body: text.to_owned(), parts: Vec::new() };
    }
    let (first, rest) = text.split_once('\n').unwrap_or((text, ""));
    let title = first.trim().trim_start_matches('#').trim();
    let title = title.strip_prefix("Title:").map_or(title, str::trim);
    let title = title.trim_matches('*').trim();
    let limit = if matches!(task, WriteTask::Commit { .. }) { COMMIT_TITLE_LIMIT } else { REQUEST_TITLE_LIMIT };
    let body = rest.trim();
    if title.chars().count() <= limit {
        return Written { title: title.to_owned(), body: body.to_owned(), parts: Vec::new() };
    }
    // A title far too long (an agent that wrote everything on one line):
    // its first sentence, or its first words, become the title; the whole
    // line goes to the description.
    let short = shorten(title, limit);
    let body = if body.is_empty() { title.to_owned() } else { format!("{title}\n\n{body}") };
    Written { title: short, body, parts: Vec::new() }
}

/// Commit titles longer than this are shortened (the commit form's limit).
const COMMIT_TITLE_LIMIT: usize = 72;
const REQUEST_TITLE_LIMIT: usize = 100;

/// The first sentence of `text` if it fits in `limit` characters, else as
/// many whole words as fit.
fn shorten(text: &str, limit: usize) -> String {
    let sentence = text
        .char_indices()
        .find(|&(i, c)| matches!(c, '.' | ';') && text[i + c.len_utf8()..].starts_with(' '))
        .map(|(i, _)| text[..i].trim());
    if let Some(sentence) = sentence.filter(|s| !s.is_empty() && s.chars().count() <= limit) {
        return sentence.to_owned();
    }
    let mut short = String::new();
    for word in text.split_whitespace() {
        let wanted =
            if short.is_empty() { word.chars().count() } else { short.chars().count() + 1 + word.chars().count() };
        if wanted > limit {
            break;
        }
        if !short.is_empty() {
            short.push(' ');
        }
        short.push_str(word);
    }
    if short.is_empty() {
        text.chars().take(limit).collect()
    } else {
        short.trim_end_matches([',', ';', ':']).to_owned()
    }
}

fn failed(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::AgentFailed, message)
}

/// Runs the agent's command line through the login shell (so its PATH is the
/// user's), with `input` on its standard input. It runs in an empty folder:
/// agents run what a project's own settings say (hooks, tools), here without
/// asking, and the repository may be anybody's. `input` has all they need.
pub fn run_agent(command: &str, input: &str, profile: Option<&ProfileEnv>) -> Result<String, AppError> {
    let command = command.trim();
    if command.is_empty() || command.contains(['\n', '\r', '\0']) {
        return Err(AppError::new(ErrorCode::InvalidInput, "Set the agent command in Settings > Agent writing."));
    }
    let folder = tempfile::Builder::new()
        .prefix("gitmamoru-agent-")
        .tempdir()
        .map_err(|e| failed("The agent could not be started.").with_detail(e.to_string()))?;
    // Some agents refuse to work outside a repository.
    let _ = Command::new("git").args(["init", "-q"]).current_dir(folder.path()).output();
    let mut shell = Command::new(login_shell());
    if let Some(profile) = profile {
        for var in profile.cleared() {
            shell.env_remove(var);
        }
        shell.envs(profile.vars());
    }
    let mut child = shell
        .args(["-l", "-c", command])
        .current_dir(folder.path())
        .env_remove("GIT_ASKPASS")
        .env_remove("SSH_ASKPASS")
        .env_remove("GITMAMORU_ASKPASS_SOCKET")
        .env_remove("GITMAMORU_ASKPASS_TOKEN")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| failed("The agent could not be started.").with_detail(e.to_string()))?;
    let mut stdin = child.stdin.take().expect("piped");
    let input = input.to_owned();
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let mut stdout = child.stdout.take().expect("piped");
    let reader = std::thread::spawn(move || {
        let mut out = Vec::new();
        let _ = stdout.read_to_end(&mut out);
        out
    });
    let mut stderr = child.stderr.take().expect("piped");
    let errors = std::thread::spawn(move || {
        let mut out = Vec::new();
        let _ = stderr.read_to_end(&mut out);
        out
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(failed("The agent took too long and was stopped.")
                    .with_detail("The agent took too long and was stopped."));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(failed("The agent could not be followed.").with_detail(e.to_string())),
        }
    };
    let _ = writer.join();
    let out = reader.join().unwrap_or_default();
    let err = String::from_utf8_lossy(&errors.join().unwrap_or_default()).trim().to_owned();
    let answer = String::from_utf8_lossy(&out).trim().to_owned();
    if !status.success() {
        let detail = if err.is_empty() { answer } else { err };
        return Err(
            failed(format!("The agent ended with an error ({status}).")).with_detail(redact(&detail).into_owned())
        );
    }
    if answer.is_empty() {
        return Err(failed("The agent gave no answer.").with_detail(redact(&err).into_owned()));
    }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    const COMMIT: WriteTask = WriteTask::Commit { amend: false };

    #[test]
    fn answers_become_title_and_body() {
        assert_eq!(
            parse(&COMMIT, "fix(menu): keep the order\n\nThe menu kept\nits order.\n"),
            Written {
                title: "fix(menu): keep the order".into(),
                body: "The menu kept\nits order.".into(),
                parts: Vec::new()
            }
        );
        assert_eq!(
            parse(&COMMIT, "```\nfeat: x\n\nbody\n```"),
            Written { title: "feat: x".into(), body: "body".into(), parts: Vec::new() }
        );
        let mr = WriteTask::MergeRequest { source: "a".into(), target: "b".into() };
        assert_eq!(parse(&mr, "# Title: Menu order\n\n## Why\n- x").title, "Menu order");
        assert_eq!(parse(&mr, "**Menu order**\n\nx").title, "Menu order");
        let explain = WriteTask::Explain { oid: "a".repeat(40) };
        assert_eq!(parse(&explain, "## What\nx\n").body, "## What\nx");
    }

    #[test]
    fn a_title_too_long_is_shortened_and_kept_in_the_description() {
        let line = "Remove the Next.js frontend names from the template comments; the templates of \
            the node, paragraph and views modules no longer mention the frontend files at all";
        let written = parse(&COMMIT, line);
        assert_eq!(written.title, "Remove the Next.js frontend names from the template comments");
        assert_eq!(written.body, line);
        let words = "word ".repeat(40);
        let written = parse(&COMMIT, &format!("{words}\n\nMore."));
        assert!(written.title.chars().count() <= 72);
        assert!(written.title.starts_with("word word"));
        assert!(written.body.ends_with("More."));
        // A Conventional Commits type is not a sentence of its own.
        let typed = format!("feat(menu): {}", "keep the order of the items ".repeat(5));
        assert!(parse(&COMMIT, &typed).title.starts_with("feat(menu): keep the order"));
        // A title within the limit stays as it is.
        assert_eq!(parse(&COMMIT, "fix: a\n\nb").title, "fix: a");
    }

    #[test]
    fn the_prompt_has_the_rules_and_the_changes() {
        let text = prompt(&COMMIT, "Respond in French.", "Use Conventional Commits.", "DIFF");
        assert!(text.contains("commit message"));
        assert!(text.contains("Respond in French.\nUse Conventional Commits.\n"));
        assert!(text.ends_with("DIFF"));
        assert!(!prompt(&COMMIT, " ", "", "DIFF").contains("Follow these instructions"));
    }

    #[test]
    fn images_binary_and_large_files_are_named_only() {
        let numstat = b"3\t1\tsrc/a.rs\0-\t-\tdata.bin2\x002\t0\tlogo.SVG\0900\t20\tcomposer.lock\0\
            1\t1\t\0old.png\0new.png\0";
        let left = left_out(numstat, 500);
        assert_eq!(
            left,
            [
                ("data.bin2".to_owned(), Left::Binary),
                ("logo.SVG".to_owned(), Left::Image),
                ("composer.lock".to_owned(), Left::Large(920)),
                ("new.png".to_owned(), Left::Image),
            ]
        );
        assert_eq!(left_out(b"900\t20\tcomposer.lock\0", 0), []);
    }

    #[test]
    fn a_resolve_request_comes_in_camel_case() {
        let request: WriteRequest = serde_json::from_str(
            r#"{"task":{"kind":"resolve","file":"a.php","oursLabel":"main","theirsLabel":"feature",
                "conflicts":[{"before":"x\n","ours":"a\n","base":null,"theirs":"b\n","after":"y\n"}]},
                "command":"c","global":"","instructions":""}"#,
        )
        .unwrap();
        let WriteTask::Resolve { conflicts, ours_label, .. } = &request.task else { panic!("not a resolve task") };
        assert_eq!((ours_label.as_str(), conflicts.len()), ("main", 1));
        let text = prompt(&request.task, "", "", "CONTEXT");
        assert!(text.contains("=== RESOLUTION n ==="));
    }

    #[test]
    fn resolutions_are_read_per_conflict() {
        let answer = "Here you go\n=== RESOLUTION 1 ===\n    $a = 1;\n    $b = 2;\n\n=== RESOLUTION 2 ===\n```php\nreturn $x;\n```\n";
        assert_eq!(parse_resolutions(answer, 2).unwrap(), ["    $a = 1;\n    $b = 2;\n", "return $x;\n"]);
        // An empty resolution removes the conflict's lines.
        assert_eq!(parse_resolutions("=== RESOLUTION 1 ===\n", 1).unwrap(), [""]);
        assert!(parse_resolutions("=== RESOLUTION 1 ===\nx\n", 2).is_err());
    }

    #[test]
    fn long_changes_are_cut_on_a_character() {
        let text = cut("é".repeat(10), 5);
        assert!(text.starts_with("éé"));
        assert!(text.contains("left out"));
    }

    #[test]
    fn the_agent_gets_the_request_on_stdin() {
        let seen = run_agent("pwd; ls; git rev-parse --is-inside-work-tree", "x", None).unwrap();
        let lines: Vec<_> = seen.lines().collect();
        assert!(lines[0].contains("gitmamoru-agent-") && lines[1..] == ["true"], "an empty repository: {seen}");
        assert!(!Path::new(lines[0]).exists());
        assert_eq!(run_agent("tr a-z A-Z", "hello", None).unwrap(), "HELLO");
        let failed = run_agent("echo oops >&2; exit 3", "x", None).unwrap_err();
        assert!(failed.detail.as_deref().unwrap_or("").contains("oops"));
        assert!(run_agent("  ", "x", None).is_err());
        assert!(run_agent("cat >/dev/null", "x", None).is_err(), "no answer");
    }
}
