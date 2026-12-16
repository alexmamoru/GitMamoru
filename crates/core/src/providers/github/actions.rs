//! GitHub Actions: workflow runs as the model's pipelines, their jobs and
//! logs, starting, re-running and cancelling (GL-CI-1..5, PRV-5).

use serde::Deserialize;

use super::client::{GithubClient, PER_PAGE, repo_path};
use super::types::{GhUser, ci_status};
use crate::providers::error::ProviderError;
use crate::providers::logs::{MAX_LOG_BYTES, clean_log};
use crate::providers::model::{CiAction, Job, Paged, Pipeline, check_ref};

/// Most jobs read for one run.
const MAX_JOBS: usize = 1000;

#[derive(Debug, Deserialize)]
struct Run {
    id: u64,
    #[serde(default)]
    run_number: Option<u64>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    display_title: Option<String>,
    status: String,
    #[serde(default)]
    conclusion: Option<String>,
    #[serde(default)]
    head_branch: Option<String>,
    head_sha: String,
    #[serde(default)]
    event: Option<String>,
    html_url: String,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
    #[serde(default)]
    run_started_at: Option<String>,
    #[serde(default)]
    actor: Option<GhUser>,
    #[serde(default)]
    triggering_actor: Option<GhUser>,
}

impl From<Run> for Pipeline {
    fn from(run: Run) -> Self {
        let finished = run.status == "completed";
        Self {
            id: run.id.to_string(),
            status: ci_status(&run.status, run.conclusion.as_deref()),
            git_ref: run.head_branch.unwrap_or_default(),
            sha: run.head_sha,
            source: run.event,
            web_url: run.html_url,
            created_at: run.created_at,
            updated_at: run.updated_at.clone(),
            user: run.triggering_actor.or(run.actor).map(Into::into),
            started_at: run.run_started_at,
            finished_at: if finished { run.updated_at } else { None },
            duration: None,
            name: run.name.or(run.display_title),
            number: run.run_number,
        }
    }
}

#[derive(Debug, Deserialize)]
struct Runs {
    #[serde(default)]
    total_count: u32,
    #[serde(default)]
    workflow_runs: Vec<Run>,
}

/// A run id: GitHub's are numbers.
fn number(id: &str) -> Result<u64, ProviderError> {
    id.parse().map_err(|_| ProviderError::InvalidInput("invalid id"))
}

/// One page of a repository's workflow runs, newest first, of one branch
/// when `git_ref` is given (GL-CI-1).
pub fn list(
    client: &GithubClient,
    project: &str,
    git_ref: Option<&str>,
    page: u32,
) -> Result<Paged<Pipeline>, ProviderError> {
    let page = page.max(1);
    let page_text = page.to_string();
    let per_page = PER_PAGE.to_string();
    let mut query = vec![("page", page_text.as_str()), ("per_page", per_page.as_str())];
    if let Some(name) = git_ref.map(str::trim).filter(|name| !name.is_empty()) {
        query.push(("branch", name));
    }
    let runs: Runs = client.get(&format!("{}/actions/runs", repo_path(project)?), &query)?;
    let next = (page * PER_PAGE < runs.total_count).then_some(page + 1);
    Ok(Paged { items: runs.workflow_runs.into_iter().map(Into::into).collect(), next, total: Some(runs.total_count) })
}

/// One run (GL-CI-1).
pub fn details(client: &GithubClient, project: &str, id: &str) -> Result<Pipeline, ProviderError> {
    let run: Run = client.get(&format!("{}/actions/runs/{}", repo_path(project)?, number(id)?), &[])?;
    Ok(run.into())
}

/// Its jobs, latest attempt (GL-CI-2). GitHub has no stages: the jobs are
/// grouped under the workflow's name.
pub fn jobs(client: &GithubClient, project: &str, id: &str, workflow: &str) -> Result<Vec<Job>, ProviderError> {
    #[derive(Deserialize)]
    struct GhJob {
        id: u64,
        name: String,
        status: String,
        #[serde(default)]
        conclusion: Option<String>,
        #[serde(default)]
        html_url: Option<String>,
        #[serde(default)]
        created_at: Option<String>,
        #[serde(default)]
        started_at: Option<String>,
        #[serde(default)]
        completed_at: Option<String>,
    }
    #[derive(Deserialize)]
    struct Jobs {
        #[serde(default)]
        total_count: usize,
        #[serde(default)]
        jobs: Vec<GhJob>,
    }
    let path = format!("{}/actions/runs/{}/jobs", repo_path(project)?, number(id)?);
    let mut all = Vec::new();
    let mut page = 1u32;
    loop {
        let page_text = page.to_string();
        let found: Jobs = client.get(&path, &[("filter", "latest"), ("per_page", "100"), ("page", &page_text)])?;
        let count = found.jobs.len();
        all.extend(found.jobs);
        if count == 0 || all.len() >= found.total_count || all.len() >= MAX_JOBS {
            break;
        }
        page += 1;
    }
    Ok(all
        .into_iter()
        .map(|job| Job {
            id: job.id.to_string(),
            name: job.name,
            stage: workflow.to_owned(),
            status: ci_status(&job.status, job.conclusion.as_deref()),
            allow_failure: false,
            web_url: job.html_url.unwrap_or_default(),
            created_at: job.created_at,
            started_at: job.started_at,
            finished_at: job.completed_at,
            duration: None,
            user: None,
        })
        .collect())
}

/// Removes the timestamp GitHub puts before each log line.
fn without_timestamps(raw: &str) -> String {
    raw.split('\n')
        .map(|line| {
            let stamped = line.len() > 29
                && line.as_bytes()[4] == b'-'
                && line.as_bytes()[10] == b'T'
                && line[..30].contains('Z');
            if stamped { line.split_once(' ').map_or(line, |(_, rest)| rest) } else { line }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// A job's log, cleaned for reading (GL-CI-3). GitHub answers with a
/// redirect to a storage address; the token is not sent there.
pub fn log(client: &GithubClient, project: &str, job: &str) -> Result<String, ProviderError> {
    let path = format!("{}/actions/jobs/{}/logs", repo_path(project)?, number(job)?);
    let raw = client.text(&path, 64 * MAX_LOG_BYTES as u64)?;
    Ok(clean_log(&without_timestamps(&raw)))
}

/// Starts the workflows of a branch or tag that can be started by hand
/// (`workflow_dispatch`), as "run pipeline" starts a GitLab pipeline
/// (GL-CI-4). GitHub does not answer with the run; the newest one started by
/// hand for that ref is given when it already shows, else `None`.
pub fn run(client: &GithubClient, project: &str, git_ref: &str) -> Result<Option<Pipeline>, ProviderError> {
    #[derive(Deserialize)]
    struct Workflow {
        id: u64,
        path: String,
        state: String,
    }
    #[derive(Deserialize)]
    struct Workflows {
        #[serde(default)]
        workflows: Vec<Workflow>,
    }
    #[derive(Deserialize)]
    struct Content {
        #[serde(default)]
        content: String,
    }
    let git_ref = check_ref(git_ref)?;
    let path = repo_path(project)?;
    let workflows: Workflows = client.get(&format!("{path}/actions/workflows"), &[("per_page", "100")])?;
    let mut started = 0;
    for workflow in workflows.workflows.iter().filter(|w| w.state == "active") {
        // Only workflows that declare `workflow_dispatch` can be started.
        let file: Content = match client.get(&format!("{path}/contents/{}", workflow.path), &[("ref", git_ref)]) {
            Ok(file) => file,
            Err(ProviderError::NotFound) => continue,
            Err(error) => return Err(error),
        };
        let text = base64_text(&file.content);
        if !text.contains("workflow_dispatch") {
            continue;
        }
        let body = serde_json::json!({ "ref": git_ref });
        let _: serde_json::Value =
            client.send("POST", &format!("{path}/actions/workflows/{}/dispatches", workflow.id), &body)?;
        started += 1;
    }
    if started == 0 {
        return Err(ProviderError::Failed {
            status: 422,
            message: "no workflow of this branch can be started by hand (workflow_dispatch)".into(),
        });
    }
    std::thread::sleep(std::time::Duration::from_secs(2));
    let runs: Runs = client.get(
        &format!("{path}/actions/runs"),
        &[("branch", git_ref), ("event", "workflow_dispatch"), ("per_page", "1")],
    )?;
    Ok(runs.workflow_runs.into_iter().next().map(Into::into))
}

fn base64_text(content: &str) -> String {
    use base64::Engine;
    let compact: String = content.chars().filter(|c| !c.is_whitespace()).collect();
    base64::engine::general_purpose::STANDARD
        .decode(compact)
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .unwrap_or_default()
}

/// Re-runs the failed jobs of a run, or cancels it (GL-CI-5).
pub fn run_action(client: &GithubClient, project: &str, id: &str, action: CiAction) -> Result<(), ProviderError> {
    let verb = match action {
        CiAction::Retry => "rerun-failed-jobs",
        CiAction::Cancel => "cancel",
        CiAction::Play => return Err(ProviderError::Unsupported),
    };
    let path = format!("{}/actions/runs/{}/{verb}", repo_path(project)?, number(id)?);
    let _: serde_json::Value = client.send("POST", &path, &serde_json::json!({}))?;
    Ok(())
}

/// Re-runs a job (GL-CI-5). GitHub cannot cancel or start a single job.
pub fn job_action(client: &GithubClient, project: &str, job: &str, action: CiAction) -> Result<(), ProviderError> {
    if action != CiAction::Retry {
        return Err(ProviderError::Unsupported);
    }
    let path = format!("{}/actions/jobs/{}/rerun", repo_path(project)?, number(job)?);
    let _: serde_json::Value = client.send("POST", &path, &serde_json::json!({}))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn log_lines_lose_their_timestamps() {
        let raw = "2026-12-16T10:00:00.1234567Z ##[group]Run tests\n2026-12-16T10:00:01.0000000Z ok\nplain";
        assert_eq!(without_timestamps(raw), "##[group]Run tests\nok\nplain");
    }

    #[test]
    fn runs_on_the_shared_model() {
        let run: Run = serde_json::from_str(
            r#"{"id":40,"name":"CI","status":"completed","conclusion":"failure","head_branch":"main","head_sha":"abc",
                "event":"push","html_url":"https://github.com/o/r/actions/runs/40","updated_at":"2026-12-16T10:05:00Z",
                "actor":{"login":"ann"}}"#,
        )
        .unwrap();
        let pipeline = Pipeline::from(run);
        assert_eq!((pipeline.id.as_str(), pipeline.status.as_str()), ("40", "failed"));
        assert_eq!(pipeline.name.as_deref(), Some("CI"));
        assert_eq!(pipeline.finished_at.as_deref(), Some("2026-12-16T10:05:00Z"));
    }
}
