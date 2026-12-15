//! GitLab accounts (GL-ACC-1..8, GL-SEC-1..9). The token arrives once, from
//! the form that adds an account, and is never sent back (GL-SEC-8).

use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::providers::gitlab::accounts::{self, AccountStatus};
use gitmamoru_core::security::secrets::Token;
use gitmamoru_core::store::accounts::{Account, TokenStorage};
use tauri::State;

use super::blocking;
use crate::state::AppState;

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(0))
}

fn token(value: String) -> Result<Token, AppError> {
    let value = value.trim().to_owned();
    if value.is_empty() || value.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(AppError::new(ErrorCode::InvalidInput, "The token is not valid."));
    }
    Ok(Token::new(value))
}

#[tauri::command]
pub async fn gitlab_accounts(state: State<'_, AppState>) -> Result<Vec<Account>, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.list_accounts()?)).await
}

/// Whether tokens can be kept in the Secret Service (GL-SEC-9).
#[tauri::command]
pub async fn gitlab_keyring_available(state: State<'_, AppState>) -> Result<bool, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.secrets.keyring_available())).await
}

/// Adds an account, or gives an existing one a new token: the token is checked
/// against the instance first (GL-ACC-6).
#[tauri::command]
pub async fn gitlab_account_add(
    state: State<'_, AppState>,
    instance_url: String,
    token_value: String,
    session_only: bool,
) -> Result<Account, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let token = token(token_value)?;
        let (instance, user) = accounts::verify(&instance_url, &token)?;
        let storage = if session_only { TokenStorage::Session } else { TokenStorage::Keyring };
        let store = state.store()?;
        Ok(accounts::save(&store, &state.secrets, &instance, &user, &token, storage, now())?)
    })
    .await
}

#[tauri::command]
pub async fn gitlab_account_status(state: State<'_, AppState>, id: i64) -> Result<AccountStatus, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let found = {
            let store = state.store()?;
            accounts::credentials(&store, &state.secrets, id)
        };
        match found {
            Ok((account, token)) => Ok(accounts::status(&account, token)?),
            Err(accounts::AccountError::NoToken) => Ok(AccountStatus::NoToken),
            Err(error) => Err(error.into()),
        }
    })
    .await
}

/// Disconnects an account: its token is deleted first (GL-SEC-7).
#[tauri::command]
pub async fn gitlab_account_remove(state: State<'_, AppState>, id: i64) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let store = state.store()?;
        Ok(accounts::remove(&store, &state.secrets, id)?)
    })
    .await
}

/// An avatar from GitLab as a `data:` URL, for the window's content policy
/// (images from the application only). Relative paths are on the instance.
#[tauri::command]
pub async fn gitlab_avatar(state: State<'_, AppState>, id: i64, url: String) -> Result<String, AppError> {
    use base64::Engine;
    use gitmamoru_core::providers::gitlab::client::GitlabClient;
    let state = state.inner().clone();
    blocking(move || {
        let (account, token) = {
            let store = state.store()?;
            accounts::credentials(&store, &state.secrets, id)?
        };
        let client = GitlabClient::new(&account.instance_url, token)?;
        let full = if url.starts_with('/') { format!("{}{url}", client.instance()) } else { url };
        let (kind, bytes) = client.image(&full)?;
        Ok(format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
    })
    .await
}

/// A commit author's picture from the account's instance (by e-mail), as a
/// `data:` URL; `None` when GitLab has none.
#[tauri::command]
pub async fn gitlab_author_avatar(
    state: State<'_, AppState>,
    id: i64,
    email: String,
) -> Result<Option<String>, AppError> {
    use base64::Engine;
    let state = state.inner().clone();
    blocking(move || {
        with_client(&state, id, |client| {
            let Some(url) = accounts::avatar_for_email(client, &email, 80)? else { return Ok(None) };
            let full = if url.starts_with('/') { format!("{}{url}", client.instance()) } else { url };
            let (kind, bytes) = client.image(&full)?;
            Ok(Some(format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))))
        })
    })
    .await
}

/// Runs `work` with a client for the account, the database released before
/// any request is made (GL-API-9: nothing local waits on GitLab).
fn with_client<T>(
    state: &AppState,
    id: i64,
    work: impl FnOnce(&gitmamoru_core::providers::gitlab::client::GitlabClient) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let (account, token) = {
        let store = state.store()?;
        accounts::credentials(&store, &state.secrets, id)?
    };
    let client = gitmamoru_core::providers::gitlab::client::GitlabClient::new(&account.instance_url, token)?;
    work(&client)
}

use gitmamoru_core::providers::gitlab::projects::{self, Group, Paged, Project, ProjectDetails};

/// The user's projects, matching `search` (GL-PROJ-1).
#[tauri::command]
pub async fn gitlab_projects(
    state: State<'_, AppState>,
    id: i64,
    search: String,
    page: u32,
) -> Result<Paged<Project>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |c| Ok(projects::list(c, &search, page)?))).await
}

/// Top-level groups, or subgroups of `parent` (GL-PROJ-2).
#[tauri::command]
pub async fn gitlab_groups(
    state: State<'_, AppState>,
    id: i64,
    parent: Option<u64>,
    page: u32,
) -> Result<Paged<Group>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |c| Ok(projects::groups(c, parent, page)?))).await
}

#[tauri::command]
pub async fn gitlab_group_projects(
    state: State<'_, AppState>,
    id: i64,
    group: u64,
    page: u32,
) -> Result<Paged<Project>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |c| Ok(projects::group_projects(c, group, page)?))).await
}

/// A project with its branches, tags and members (GL-PROJ-3, 6, 7).
#[tauri::command]
pub async fn gitlab_project(state: State<'_, AppState>, id: i64, project: u64) -> Result<ProjectDetails, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |c| Ok(projects::details(c, project)?))).await
}

/// The GitLab side of a local repository: its remotes on connected instances
/// and the project of the first one (GL-PROJ-5). A GitLab failure leaves the
/// remotes known and the project unknown (GL-API-9).
#[tauri::command]
pub async fn gitlab_repo(
    state: State<'_, AppState>,
    path: String,
) -> Result<gitmamoru_core::providers::gitlab::links::RepoGitlab, AppError> {
    use gitmamoru_core::providers::gitlab::client::GitlabClient;
    use gitmamoru_core::providers::gitlab::links::{self, RepoGitlab, RepoLink};
    let state = state.inner().clone();
    blocking(move || {
        let root = super::absolute_path(&path)?;
        let git = state.git()?;
        let remotes = gitmamoru_core::git::remotes::list(&git, &root)?;
        let accounts = state.store()?.list_accounts()?;
        let found = links::gitlab_remotes(&remotes, &accounts);
        let names = found.iter().map(|(name, _, _)| name.clone()).collect();
        let mut link = None;
        for (remote, account, project_path) in &found {
            let Ok(Some(token)) = state.secrets.get(&account.secret_ref, account.storage) else { continue };
            let Ok(client) = GitlabClient::new(&account.instance_url, token) else { continue };
            if let Ok(Some(project)) = links::find_project(&client, project_path) {
                link = Some(RepoLink { account_id: account.id, remote: remote.clone(), project });
                break;
            }
        }
        Ok(RepoGitlab { remotes: names, link })
    })
    .await
}

use gitmamoru_core::providers::gitlab::merge_requests::{
    self, MergeRequest, MergeRequestView, MrCommit, MrFile, MrScope, MrState,
};

/// A project's merge requests (GL-MR-1).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn gitlab_merge_requests(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    mr_state: MrState,
    scope: MrScope,
    search: String,
    page: u32,
) -> Result<Paged<MergeRequest>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let (account, token) = {
            let store = state.store()?;
            accounts::credentials(&store, &state.secrets, id)?
        };
        let client = gitmamoru_core::providers::gitlab::client::GitlabClient::new(&account.instance_url, token)?;
        Ok(merge_requests::list(&client, project, mr_state, scope, &search, &account.username, page)?)
    })
    .await
}

/// One merge request with its approvals (GL-MR-4, GL-MR-5).
#[tauri::command]
pub async fn gitlab_merge_request(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
) -> Result<MergeRequestView, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        with_client(&state, id, |client| {
            let details = merge_requests::details(client, project, iid)?;
            // Approvals are extra: without them the merge request still shows.
            let approvals = merge_requests::approvals(client, project, iid).ok().flatten();
            Ok(MergeRequestView { details, approvals })
        })
    })
    .await
}

#[tauri::command]
pub async fn gitlab_mr_commits(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
) -> Result<Vec<MrCommit>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::commits(client, project, iid)?))).await
}

#[tauri::command]
pub async fn gitlab_mr_files(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
) -> Result<Vec<MrFile>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::files(client, project, iid)?))).await
}

/// Its changes as GitLab shows them by default: the merge result against the
/// target branch. `None` when there is no current merge result.
#[tauri::command]
pub async fn gitlab_mr_head_files(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
    head_sha: String,
) -> Result<Option<merge_requests::HeadChanges>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::head_files(client, project, iid, &head_sha)?)))
        .await
}

use gitmamoru_core::providers::gitlab::merge_requests::{MergeOptions, MrFields, MrUser, ProjectLabel};

/// Opens a merge request (GL-MR-2).
#[tauri::command]
pub async fn gitlab_mr_create(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    fields: MrFields,
) -> Result<MergeRequest, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::create(client, project, &fields)?))).await
}

/// Changes a merge request (GL-MR-2, GL-MR-3).
#[tauri::command]
pub async fn gitlab_mr_update(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
    fields: MrFields,
) -> Result<MergeRequest, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::update(client, project, iid, &fields)?))).await
}

/// Closes or reopens a merge request (GL-MR-8).
#[tauri::command]
pub async fn gitlab_mr_set_open(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
    open: bool,
) -> Result<MergeRequest, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::set_open(client, project, iid, open)?))).await
}

/// Approves a merge request or takes the approval back (GL-MR-6).
#[tauri::command]
pub async fn gitlab_mr_approve(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
    approve: bool,
) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::approve(client, project, iid, approve)?)))
        .await
}

/// Merges a merge request (GL-MR-7).
#[tauri::command]
pub async fn gitlab_mr_merge(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
    options: MergeOptions,
) -> Result<MergeRequest, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::merge(client, project, iid, &options)?))).await
}

/// The project's labels (GL-MR-3).
#[tauri::command]
pub async fn gitlab_project_labels(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
) -> Result<Vec<ProjectLabel>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::labels(client, project)?))).await
}

/// People of the project matching `search`, to assign or ask for a review (GL-MR-3).
#[tauri::command]
pub async fn gitlab_project_users(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    search: String,
) -> Result<Vec<MrUser>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(merge_requests::users(client, project, &search)?))).await
}

use gitmamoru_core::providers::gitlab::issues::{self, Issue, IssueFields, IssueScope, IssueState, Note};

/// A project's issues (GL-ISS-1).
#[tauri::command]
pub async fn gitlab_issues(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    issue_state: IssueState,
    scope: IssueScope,
    search: String,
    page: u32,
) -> Result<Paged<Issue>, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        with_client(&state, id, |client| Ok(issues::list(client, project, issue_state, scope, &search, page)?))
    })
    .await
}

/// One issue (GL-ISS-5).
#[tauri::command]
pub async fn gitlab_issue(state: State<'_, AppState>, id: i64, project: u64, iid: u64) -> Result<Issue, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(issues::details(client, project, iid)?))).await
}

/// Its comments (GL-ISS-4).
#[tauri::command]
pub async fn gitlab_issue_notes(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
) -> Result<Vec<Note>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(issues::notes(client, project, iid)?))).await
}

#[tauri::command]
pub async fn gitlab_issue_note_add(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
    body: String,
) -> Result<Note, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(issues::add_note(client, project, iid, &body)?))).await
}

#[tauri::command]
pub async fn gitlab_issue_create(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    fields: IssueFields,
) -> Result<Issue, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(issues::create(client, project, &fields)?))).await
}

#[tauri::command]
pub async fn gitlab_issue_update(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
    fields: IssueFields,
) -> Result<Issue, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(issues::update(client, project, iid, &fields)?))).await
}

#[tauri::command]
pub async fn gitlab_issue_set_open(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    iid: u64,
    open: bool,
) -> Result<Issue, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(issues::set_open(client, project, iid, open)?))).await
}

use gitmamoru_core::providers::gitlab::pipelines::{self, CiAction, Pipeline, PipelineView};

/// A project's pipelines, of one branch or tag when `git_ref` is given (GL-CI-1).
#[tauri::command]
pub async fn gitlab_pipelines(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    git_ref: Option<String>,
    page: u32,
) -> Result<Paged<Pipeline>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(pipelines::list(client, project, git_ref.as_deref(), page)?)))
        .await
}

/// One pipeline and its jobs (GL-CI-1, 2).
#[tauri::command]
pub async fn gitlab_pipeline(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    pipeline: u64,
) -> Result<PipelineView, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        with_client(&state, id, |client| {
            Ok(PipelineView {
                pipeline: pipelines::details(client, project, pipeline)?,
                jobs: pipelines::jobs(client, project, pipeline)?,
            })
        })
    })
    .await
}

/// A job's log, cleaned for reading (GL-CI-3).
#[tauri::command]
pub async fn gitlab_job_log(state: State<'_, AppState>, id: i64, project: u64, job: u64) -> Result<String, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(pipelines::log(client, project, job)?))).await
}

/// Runs a pipeline for a branch or tag (GL-CI-4).
#[tauri::command]
pub async fn gitlab_pipeline_run(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    git_ref: String,
) -> Result<Pipeline, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(pipelines::run(client, project, &git_ref)?))).await
}

/// Retries or cancels a pipeline (GL-CI-5).
#[tauri::command]
pub async fn gitlab_pipeline_action(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    pipeline: u64,
    action: CiAction,
) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        with_client(&state, id, |client| Ok(pipelines::pipeline_action(client, project, pipeline, action)?))
    })
    .await
}

/// Retries, cancels or plays a job (GL-CI-5).
#[tauri::command]
pub async fn gitlab_job_action(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    job: u64,
    action: CiAction,
) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(pipelines::job_action(client, project, job, action)?))).await
}

use gitmamoru_core::providers::gitlab::releases::{self, NewRelease, Release};

/// A project's releases (GL-REL-1).
#[tauri::command]
pub async fn gitlab_releases(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    page: u32,
) -> Result<Paged<Release>, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(releases::list(client, project, page)?))).await
}

/// The release of a tag (GL-REL-1, 3).
#[tauri::command]
pub async fn gitlab_release(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    tag: String,
) -> Result<Release, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(releases::details(client, project, &tag)?))).await
}

/// Creates a release (GL-REL-2).
#[tauri::command]
pub async fn gitlab_release_create(
    state: State<'_, AppState>,
    id: i64,
    project: u64,
    release: NewRelease,
) -> Result<Release, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, |client| Ok(releases::create(client, project, &release)?))).await
}
