//! CI/CD: pipelines and their history, jobs, job logs, running a pipeline,
//! retrying and cancelling (GL-CI-1..5).

use super::client::{GitlabClient, project_path};
use crate::providers::error::ProviderError;
use crate::providers::logs::{MAX_LOG_BYTES, clean_log};
use crate::providers::model::{CiAction, Job, Paged, Pipeline, check_project_key, check_ref};

/// Most jobs read for one pipeline.
const MAX_JOBS: usize = 1000;

/// GitLab's pipeline and job ids are numbers.
fn number(id: &str) -> Result<u64, ProviderError> {
    id.parse().map_err(|_| ProviderError::InvalidInput("invalid id"))
}

/// One page of a project's pipelines, newest first, of one branch or tag
/// when `git_ref` is given (GL-CI-1).
pub fn list(
    client: &GitlabClient,
    project: &str,
    git_ref: Option<&str>,
    page: u32,
) -> Result<Paged<Pipeline>, ProviderError> {
    let mut query = vec![("order_by", "id"), ("sort", "desc")];
    if let Some(name) = git_ref.map(str::trim).filter(|name| !name.is_empty()) {
        query.push(("ref", name));
    }
    Ok(client.page(&format!("/projects/{}/pipelines", project_path(project)?), &query, page)?.into())
}

/// One pipeline, with who started it and how long it took (GL-CI-1).
pub fn details(client: &GitlabClient, project: &str, id: &str) -> Result<Pipeline, ProviderError> {
    client.get(&format!("/projects/{}/pipelines/{}", project_path(project)?, number(id)?), &[])
}

/// Its jobs (the latest try of each), in stage order (GL-CI-2). GitLab
/// gives them newest first.
pub fn jobs(client: &GitlabClient, project: &str, id: &str) -> Result<Vec<Job>, ProviderError> {
    let path = format!("/projects/{}/pipelines/{}/jobs", project_path(project)?, number(id)?);
    let mut all: Vec<Job> = client.all(&path, &[], MAX_JOBS)?;
    all.reverse();
    Ok(all)
}

/// A job's log, cleaned for reading (GL-CI-3). Only the end of a long log
/// is read.
pub fn log(client: &GitlabClient, project: &str, job: &str) -> Result<String, ProviderError> {
    check_project_key(project)?;
    let path = format!("/projects/{}/jobs/{}/trace", project_path(project)?, number(job)?);
    let raw = client.text(&path, 64 * MAX_LOG_BYTES as u64)?;
    Ok(clean_log(&raw))
}

/// Runs a pipeline for a branch or tag (GL-CI-4).
pub fn run(client: &GitlabClient, project: &str, git_ref: &str) -> Result<Pipeline, ProviderError> {
    let git_ref = check_ref(git_ref)?;
    let body = serde_json::json!({ "ref": git_ref });
    client.send("POST", &format!("/projects/{}/pipeline", project_path(project)?), &body)
}

/// Retries the failed jobs of a pipeline, or cancels it (GL-CI-5).
pub fn pipeline_action(client: &GitlabClient, project: &str, id: &str, action: CiAction) -> Result<(), ProviderError> {
    let verb = match action {
        CiAction::Retry => "retry",
        CiAction::Cancel => "cancel",
        CiAction::Play => return Err(ProviderError::InvalidInput("a pipeline cannot be played")),
    };
    let path = format!("/projects/{}/pipelines/{}/{verb}", project_path(project)?, number(id)?);
    let _: serde_json::Value = client.send("POST", &path, &serde_json::json!({}))?;
    Ok(())
}

/// Retries, cancels or plays (starts a manual) job (GL-CI-5).
pub fn job_action(client: &GitlabClient, project: &str, job: &str, action: CiAction) -> Result<(), ProviderError> {
    let verb = match action {
        CiAction::Retry => "retry",
        CiAction::Cancel => "cancel",
        CiAction::Play => "play",
    };
    let path = format!("/projects/{}/jobs/{}/{verb}", project_path(project)?, number(job)?);
    let _: serde_json::Value = client.send("POST", &path, &serde_json::json!({}))?;
    Ok(())
}
