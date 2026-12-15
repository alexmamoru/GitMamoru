//! CI/CD: pipelines and their history, jobs, job logs, running a pipeline,
//! retrying and cancelling (GL-CI-1..5).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::client::{GitlabClient, GitlabError};
use super::merge_requests::MrUser;
use super::projects::Paged;

/// Most jobs read for one pipeline.
const MAX_JOBS: usize = 1000;
/// Job logs longer than this keep their end only, where failures show.
pub const MAX_LOG_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Pipeline {
    #[ts(type = "number")]
    pub id: u64,
    /// `created`, `waiting_for_resource`, `preparing`, `pending`, `running`,
    /// `success`, `failed`, `canceled`, `skipped`, `manual`, `scheduled`.
    pub status: String,
    /// The branch or tag (`ref` in JSON).
    #[serde(rename = "ref")]
    pub git_ref: String,
    pub sha: String,
    #[serde(default)]
    pub source: Option<String>,
    pub web_url: String,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    /// In the details only.
    #[serde(default)]
    pub user: Option<MrUser>,
    #[serde(default)]
    pub started_at: Option<String>,
    #[serde(default)]
    pub finished_at: Option<String>,
    /// Seconds.
    #[serde(default)]
    pub duration: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Job {
    #[ts(type = "number")]
    pub id: u64,
    pub name: String,
    pub stage: String,
    pub status: String,
    #[serde(default)]
    pub allow_failure: bool,
    pub web_url: String,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub started_at: Option<String>,
    #[serde(default)]
    pub finished_at: Option<String>,
    /// Seconds.
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default)]
    pub user: Option<MrUser>,
}

/// One pipeline with its jobs, as the frontend shows it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PipelineView {
    pub pipeline: Pipeline,
    pub jobs: Vec<Job>,
}

/// One page of a project's pipelines, newest first, of one branch or tag
/// when `git_ref` is given (GL-CI-1).
pub fn list(
    client: &GitlabClient,
    project: u64,
    git_ref: Option<&str>,
    page: u32,
) -> Result<Paged<Pipeline>, GitlabError> {
    let mut query = vec![("order_by", "id"), ("sort", "desc")];
    if let Some(name) = git_ref.map(str::trim).filter(|name| !name.is_empty()) {
        query.push(("ref", name));
    }
    Ok(client.page(&format!("/projects/{project}/pipelines"), &query, page)?.into())
}

/// One pipeline, with who started it and how long it took (GL-CI-1).
pub fn details(client: &GitlabClient, project: u64, id: u64) -> Result<Pipeline, GitlabError> {
    client.get(&format!("/projects/{project}/pipelines/{id}"), &[])
}

/// Its jobs (the latest try of each), in stage order as GitLab gives them
/// (GL-CI-2).
pub fn jobs(client: &GitlabClient, project: u64, id: u64) -> Result<Vec<Job>, GitlabError> {
    let mut all: Vec<Job> = Vec::new();
    let mut page = 1;
    loop {
        let found = client.page(&format!("/projects/{project}/pipelines/{id}/jobs"), &[], page)?;
        all.extend(found.items);
        match found.next {
            Some(next) if all.len() < MAX_JOBS => page = next,
            _ => break,
        }
    }
    // GitLab lists the newest first; the oldest first reads like the pipeline.
    all.reverse();
    Ok(all)
}

/// A job's log, cleaned for reading (GL-CI-3): colours and GitLab's section
/// markers removed, progress lines reduced to their last state, only the end
/// of a very long log.
pub fn log(client: &GitlabClient, project: u64, job: u64) -> Result<String, GitlabError> {
    let raw = client.text(&format!("/projects/{project}/jobs/{job}/trace"))?;
    Ok(clean_log(&raw))
}

/// Removes ANSI escapes, GitLab's `section_start:…`/`section_end:…` markers
/// and carriage-return overwrites from a job log; keeps its last
/// `MAX_LOG_BYTES`.
pub fn clean_log(raw: &str) -> String {
    let tail = if raw.len() > MAX_LOG_BYTES {
        let mut start = raw.len() - MAX_LOG_BYTES;
        while !raw.is_char_boundary(start) {
            start += 1;
        }
        &raw[start..]
    } else {
        raw
    };
    let mut out = String::with_capacity(tail.len());
    for line in tail.split('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        // A progress line rewritten in place: what was shown last.
        let shown = line.rsplit('\r').next().unwrap_or(line);
        let text = strip_ansi(shown);
        let text = strip_sections(&text);
        out.push_str(&text);
        out.push('\n');
    }
    out.truncate(out.trim_end().len());
    out
}

fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                // Parameters, then one final letter.
                for next in chars.by_ref() {
                    if next.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

/// `section_start:1700000000:build_script[collapsed=true]` and
/// `section_end:…` markers, which GitLab puts before a line's text.
fn strip_sections(text: &str) -> String {
    let mut rest = text;
    loop {
        let Some(at) = rest.find("section_start:").or_else(|| rest.find("section_end:")) else {
            return rest.to_owned();
        };
        let after = &rest[at..];
        // The marker ends at the first whitespace (or the end).
        let end = after.find(char::is_whitespace).unwrap_or(after.len());
        let before = &rest[..at];
        let remaining = &after[end..];
        if before.trim().is_empty() {
            rest = remaining.trim_start_matches(' ');
        } else {
            return format!("{before}{}", strip_sections(remaining));
        }
    }
}

/// Runs a new pipeline for a branch or tag (GL-CI-4).
pub fn run(client: &GitlabClient, project: u64, git_ref: &str) -> Result<Pipeline, GitlabError> {
    #[derive(Serialize)]
    struct Body<'a> {
        #[serde(rename = "ref")]
        git_ref: &'a str,
    }
    let git_ref = git_ref.trim();
    if git_ref.is_empty() || git_ref.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(GitlabError::InvalidInput("invalid branch or tag"));
    }
    client.send("POST", &format!("/projects/{project}/pipeline"), &Body { git_ref })
}

/// Retries or cancels a whole pipeline (GL-CI-5).
pub fn pipeline_action(client: &GitlabClient, project: u64, id: u64, action: CiAction) -> Result<(), GitlabError> {
    let verb = match action {
        CiAction::Retry => "retry",
        CiAction::Cancel => "cancel",
        CiAction::Play => return Err(GitlabError::InvalidInput("a pipeline cannot be played")),
    };
    let _: serde_json::Value =
        client.send("POST", &format!("/projects/{project}/pipelines/{id}/{verb}"), &serde_json::json!({}))?;
    Ok(())
}

/// Retries, cancels or starts (a manual job) one job (GL-CI-5).
pub fn job_action(client: &GitlabClient, project: u64, job: u64, action: CiAction) -> Result<(), GitlabError> {
    let verb = match action {
        CiAction::Retry => "retry",
        CiAction::Cancel => "cancel",
        CiAction::Play => "play",
    };
    let _: serde_json::Value =
        client.send("POST", &format!("/projects/{project}/jobs/{job}/{verb}"), &serde_json::json!({}))?;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CiAction {
    Retry,
    Cancel,
    /// A manual job.
    Play,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn logs_lose_colours_sections_and_progress() {
        let raw = "\u{1b}[0KRunning with gitlab-runner\r\n\
                   section_start:1700000000:prepare_script\r\u{1b}[0K\u{1b}[0K\u{1b}[36;1mPreparing\u{1b}[0;m\n\
                   Downloading 10%\rDownloading 50%\rDownloading 100%\n\
                   section_end:1700000001:prepare_script\r\u{1b}[0K\n\
                   \u{1b}[32;1mJob succeeded\u{1b}[0;m\n";
        assert_eq!(clean_log(raw), "Running with gitlab-runner\nPreparing\nDownloading 100%\n\nJob succeeded");
    }

    #[test]
    fn long_logs_keep_their_end() {
        let raw = format!("{}\nthe end", "x".repeat(MAX_LOG_BYTES + 100));
        let cleaned = clean_log(&raw);
        assert!(cleaned.ends_with("the end"));
        assert!(cleaned.len() <= MAX_LOG_BYTES);
    }
}
