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
use crate::git::{Git, GitError, RunOptions, is_object_id};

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
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Written {
    /// The first line (a title), empty for explanations.
    pub title: String,
    /// The rest; the whole answer for explanations.
    pub body: String,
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

/// The changes the agent writes about, as text.
pub fn context(git: &Git, root: &Path, task: &WriteTask) -> Result<String, AppError> {
    match task {
        WriteTask::Commit { amend } => {
            let branch = git_text(git, root, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_default();
            let recent = git_text(git, root, &["log", "-10", "--format=%s"]).unwrap_or_default();
            let mut diff = git_text(git, root, &["diff", "--cached", "--stat", "-p", "-M"])?;
            if diff.trim().is_empty() && *amend {
                diff = git_text(git, root, &["show", "--stat", "-p", "-M", "--format=", "HEAD"])?;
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
            let diff = git_text(git, root, &["diff", "--stat", "-p", "-M", &three_dot])?;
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
            let shown = git_text(git, root, &["show", "--stat", "-p", "-M", "--format=fuller", oid])?;
            Ok(format!("The commit (git show):\n{}", cut(shown, MAX_CONTEXT)))
        }
    }
}

/// The whole request sent to the agent.
pub fn prompt(task: &WriteTask, global: &str, instructions: &str, context: &str) -> String {
    let (what, form) = match task {
        WriteTask::Commit { .. } => (
            "a Git commit message for the changes below",
            "Answer with the message only. First line: the commit title. Then, if useful, an empty \
             line and the description.",
        ),
        WriteTask::MergeRequest { .. } => (
            "the title and description of a GitLab merge request for the changes below",
            "Answer with these only. First line: the title. Then an empty line and the description \
             in Markdown.",
        ),
        WriteTask::Explain { .. } => (
            "an explanation of the commit below for a developer",
            "Answer with the explanation only; Markdown is allowed.",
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
        return Written { title: String::new(), body: text.to_owned() };
    }
    let (first, rest) = text.split_once('\n').unwrap_or((text, ""));
    let title = first.trim().trim_start_matches('#').trim();
    let title = title.strip_prefix("Title:").map_or(title, str::trim);
    let title = title.trim_matches('*').trim();
    Written { title: title.to_owned(), body: rest.trim().to_owned() }
}

/// The user's login shell: `$SHELL`, else `/bin/sh`.
fn login_shell() -> String {
    std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/sh".to_owned())
}

/// Runs the agent's command line in `root` through the login shell (so its
/// PATH is the user's), with `input` on its standard input.
pub fn run_agent(command: &str, root: &Path, input: &str) -> Result<String, AppError> {
    let command = command.trim();
    if command.is_empty() || command.contains(['\n', '\r', '\0']) {
        return Err(AppError::new(ErrorCode::InvalidInput, "Set the agent command in Settings > Agent writing."));
    }
    let mut child = Command::new(login_shell())
        .args(["-l", "-c", command])
        .current_dir(root)
        .env_remove("GIT_ASKPASS")
        .env_remove("SSH_ASKPASS")
        .env_remove("GITMAMORU_ASKPASS_SOCKET")
        .env_remove("GITMAMORU_ASKPASS_TOKEN")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| AppError::internal("The agent could not be started.").with_detail(e.to_string()))?;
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
                return Err(AppError::internal("The agent took too long and was stopped."));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(AppError::internal("The agent could not be followed.").with_detail(e.to_string())),
        }
    };
    let _ = writer.join();
    let out = reader.join().unwrap_or_default();
    let err = String::from_utf8_lossy(&errors.join().unwrap_or_default()).trim().to_owned();
    let answer = String::from_utf8_lossy(&out).trim().to_owned();
    if !status.success() {
        let detail = if err.is_empty() { answer } else { err };
        return Err(AppError::internal(format!("The agent ended with an error ({status}).")).with_detail(detail));
    }
    if answer.is_empty() {
        return Err(AppError::internal("The agent gave no answer.").with_detail(err));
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
            Written { title: "fix(menu): keep the order".into(), body: "The menu kept\nits order.".into() }
        );
        assert_eq!(
            parse(&COMMIT, "```\nfeat: x\n\nbody\n```"),
            Written { title: "feat: x".into(), body: "body".into() }
        );
        let mr = WriteTask::MergeRequest { source: "a".into(), target: "b".into() };
        assert_eq!(parse(&mr, "# Title: Menu order\n\n## Why\n- x").title, "Menu order");
        assert_eq!(parse(&mr, "**Menu order**\n\nx").title, "Menu order");
        let explain = WriteTask::Explain { oid: "a".repeat(40) };
        assert_eq!(parse(&explain, "## What\nx\n").body, "## What\nx");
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
    fn long_changes_are_cut_on_a_character() {
        let text = cut("é".repeat(10), 5);
        assert!(text.starts_with("éé"));
        assert!(text.contains("left out"));
    }

    #[test]
    fn the_agent_gets_the_request_on_stdin() {
        let dir = std::env::temp_dir();
        assert_eq!(run_agent("tr a-z A-Z", &dir, "hello").unwrap(), "HELLO");
        let failed = run_agent("echo oops >&2; exit 3", &dir, "x").unwrap_err();
        assert!(failed.detail.as_deref().unwrap_or("").contains("oops"));
        assert!(run_agent("  ", &dir, "x").is_err());
        assert!(run_agent("cat >/dev/null", &dir, "x").is_err(), "no answer");
    }
}
