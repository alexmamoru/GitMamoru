//! Bitbucket Pipelines: runs and their history, steps and their logs,
//! running a pipeline for a branch, stopping one (GL-CI-1..5, PRV-6).
//! Bitbucket cannot re-run a pipeline or a step through its API.

use serde::Deserialize;

use super::client::{BitbucketClient, PER_PAGE, repo_path, uuid_path};
use super::types::{BbUser, ci_status};
use crate::providers::error::ProviderError;
use crate::providers::logs::{MAX_LOG_BYTES, clean_log};
use crate::providers::model::{CiAction, Job, Paged, Pipeline, check_ref};

#[derive(Debug, Deserialize)]
struct Named {
    name: String,
}

#[derive(Debug, Deserialize)]
struct Result_ {
    name: String,
}

#[derive(Debug, Deserialize)]
struct State {
    name: String,
    #[serde(default)]
    result: Option<Result_>,
    #[serde(default)]
    stage: Option<Named>,
}

impl State {
    fn status(&self) -> String {
        ci_status(
            &self.name,
            self.result.as_ref().map(|r| r.name.as_str()),
            self.stage.as_ref().map(|s| s.name.as_str()),
        )
    }
}

#[derive(Debug, Deserialize)]
struct CommitRef {
    hash: String,
}

#[derive(Debug, Deserialize)]
struct Target {
    #[serde(default)]
    ref_name: Option<String>,
    #[serde(default)]
    commit: Option<CommitRef>,
}

#[derive(Debug, Deserialize)]
struct BbPipeline {
    uuid: String,
    build_number: u64,
    state: State,
    #[serde(default)]
    target: Option<Target>,
    #[serde(default)]
    trigger: Option<Named>,
    #[serde(default)]
    creator: Option<BbUser>,
    #[serde(default)]
    created_on: Option<String>,
    #[serde(default)]
    completed_on: Option<String>,
    #[serde(default)]
    duration_in_seconds: Option<f64>,
}

impl BbPipeline {
    fn into_pipeline(self, project: &str) -> Pipeline {
        let target = self.target;
        Pipeline {
            web_url: format!("https://bitbucket.org/{project}/pipelines/results/{}", self.build_number),
            id: self.uuid,
            status: self.state.status(),
            git_ref: target.as_ref().and_then(|t| t.ref_name.clone()).unwrap_or_default(),
            sha: target.and_then(|t| t.commit).map(|c| c.hash).unwrap_or_default(),
            source: self.trigger.map(|t| t.name.to_lowercase()),
            created_at: self.created_on.clone(),
            updated_at: self.completed_on.clone().or(self.created_on.clone()),
            user: self.creator.map(Into::into),
            started_at: self.created_on,
            finished_at: self.completed_on,
            duration: self.duration_in_seconds,
            name: None,
            number: Some(self.build_number),
        }
    }
}

/// One page of a repository's pipelines, newest first, of one branch or tag
/// when `git_ref` is given (GL-CI-1).
pub fn list(
    client: &BitbucketClient,
    project: &str,
    git_ref: Option<&str>,
    page: u32,
) -> Result<Paged<Pipeline>, ProviderError> {
    let mut query = vec![("sort", "-created_on")];
    if let Some(name) = git_ref.map(str::trim).filter(|name| !name.is_empty()) {
        query.push(("target.ref_name", name));
    }
    let found = client.page::<BbPipeline>(&format!("{}/pipelines/", repo_path(project)?), &query, page, PER_PAGE)?;
    Ok(Paged {
        items: found.items.into_iter().map(|p| p.into_pipeline(project)).collect(),
        next: found.next,
        total: found.total,
    })
}

/// One pipeline (GL-CI-1).
pub fn details(client: &BitbucketClient, project: &str, id: &str) -> Result<Pipeline, ProviderError> {
    let found: BbPipeline = client.get(&format!("{}/pipelines/{}", repo_path(project)?, uuid_path(id)?), &[])?;
    Ok(found.into_pipeline(project))
}

/// Its steps, as jobs of one stage (GL-CI-2).
pub fn steps(client: &BitbucketClient, project: &str, pipeline: &Pipeline) -> Result<Vec<Job>, ProviderError> {
    #[derive(Deserialize)]
    struct Step {
        uuid: String,
        #[serde(default)]
        name: Option<String>,
        state: State,
        #[serde(default)]
        started_on: Option<String>,
        #[serde(default)]
        completed_on: Option<String>,
        #[serde(default)]
        duration_in_seconds: Option<f64>,
    }
    let path = format!("{}/pipelines/{}/steps/", repo_path(project)?, uuid_path(&pipeline.id)?);
    let found: Vec<Step> = client.all(&path, &[], 500)?;
    Ok(found
        .into_iter()
        .enumerate()
        .map(|(index, step)| Job {
            id: step.uuid,
            name: step.name.unwrap_or_else(|| format!("Step {}", index + 1)),
            stage: "Pipeline".into(),
            status: step.state.status(),
            allow_failure: false,
            web_url: pipeline.web_url.clone(),
            created_at: step.started_on.clone(),
            started_at: step.started_on,
            finished_at: step.completed_on,
            duration: step.duration_in_seconds,
            user: None,
        })
        .collect())
}

/// A step's log, cleaned for reading (GL-CI-3).
pub fn log(client: &BitbucketClient, project: &str, pipeline: &str, step: &str) -> Result<String, ProviderError> {
    let path = format!("{}/pipelines/{}/steps/{}/log", repo_path(project)?, uuid_path(pipeline)?, uuid_path(step)?);
    let raw = client.text(&path, 64 * MAX_LOG_BYTES as u64)?;
    Ok(clean_log(&raw))
}

/// Runs the pipeline of a branch (GL-CI-4).
pub fn run(client: &BitbucketClient, project: &str, git_ref: &str) -> Result<Pipeline, ProviderError> {
    let git_ref = check_ref(git_ref)?;
    let body = serde_json::json!({
        "target": { "type": "pipeline_ref_target", "ref_type": "branch", "ref_name": git_ref }
    });
    let found: BbPipeline = client.send("POST", &format!("{}/pipelines/", repo_path(project)?), &body)?;
    Ok(found.into_pipeline(project))
}

/// Stops a pipeline (GL-CI-5); Bitbucket cannot re-run one through its API.
pub fn pipeline_action(
    client: &BitbucketClient,
    project: &str,
    id: &str,
    action: CiAction,
) -> Result<(), ProviderError> {
    if action != CiAction::Cancel {
        return Err(ProviderError::Unsupported);
    }
    let path = format!("{}/pipelines/{}/stopPipeline", repo_path(project)?, uuid_path(id)?);
    let _: serde_json::Value = client.send("POST", &path, &serde_json::json!({}))?;
    Ok(())
}
