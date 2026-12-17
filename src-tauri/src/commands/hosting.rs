//! Accounts and projects on GitLab, GitHub and Bitbucket (GL-ACC-1..8,
//! GL-SEC-1..9, PRV-1..7). Each command takes an account id; the account's
//! provider answers. The token arrives once, from the form that adds an
//! account, and is never sent back (GL-SEC-8).

use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::providers::ProviderKind;
use gitmamoru_core::providers::accounts::{self, AccountStatus, Credentials};
use gitmamoru_core::providers::error::ProviderError;
use gitmamoru_core::providers::hosting::Hosting;
use gitmamoru_core::providers::links::{self, HostedRemote, RepoHosting, RepoLink};
use gitmamoru_core::providers::model::{
    CiAction, Group, HeadChanges, Issue, IssueFields, IssueScope, IssueState, MergeOptions, MergeRequest,
    MergeRequestView, MrCommit, MrFields, MrFile, MrScope, MrState, NewRelease, Note, Paged, Pipeline, PipelineView,
    Project, ProjectDetails, ProjectLabel, Release, User,
};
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

/// Runs `work` with a client for the account, the database released before
/// any request is made (GL-API-9: nothing local waits on a provider). Errors
/// name the provider.
fn with_client<T>(
    state: &AppState,
    id: i64,
    work: impl FnOnce(&Hosting, &Account) -> Result<T, ProviderError>,
) -> Result<T, AppError> {
    let (account, hosting) = {
        let store = state.store()?;
        accounts::hosting(&store, &state.secrets, id)?
    };
    work(&hosting, &account).map_err(|error| AppError::from(error).from_provider(account.provider))
}

/// How a provider's API names the account's user in filters ("created by
/// me"): Bitbucket by UUID, the others by user name.
fn me(account: &Account) -> &str {
    match account.provider {
        ProviderKind::Bitbucket => &account.user_id,
        ProviderKind::Gitlab | ProviderKind::Github => &account.username,
    }
}

/// Runs a request for an account on a blocking thread.
async fn request<T: Send + 'static>(
    state: State<'_, AppState>,
    id: i64,
    work: impl FnOnce(&Hosting, &Account) -> Result<T, ProviderError> + Send + 'static,
) -> Result<T, AppError> {
    let state = state.inner().clone();
    blocking(move || with_client(&state, id, work)).await
}

/// An image as a `data:` URL, for the window's content policy (images from
/// the application only).
fn data_url((kind, bytes): (String, Vec<u8>)) -> String {
    use base64::Engine;
    format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
pub async fn hosting_accounts(state: State<'_, AppState>) -> Result<Vec<Account>, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.list_accounts(state.profile_id())?)).await
}

/// Whether tokens can be kept in the Secret Service (GL-SEC-9).
#[tauri::command]
pub async fn hosting_keyring_available(state: State<'_, AppState>) -> Result<bool, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.secrets.keyring_available())).await
}

/// Adds an account, or gives an existing one a new token: the token is checked
/// against the server first (GL-ACC-6). `login` is the e-mail Bitbucket's API
/// signs in with.
#[tauri::command]
pub async fn hosting_account_add(
    state: State<'_, AppState>,
    provider: ProviderKind,
    instance_url: String,
    login: Option<String>,
    token_value: String,
    session_only: bool,
) -> Result<Account, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let login = login.map(|l| l.trim().to_owned()).filter(|l| !l.is_empty());
        if login.as_deref().is_some_and(|l| l.chars().any(|c| c.is_whitespace() || c.is_control())) {
            return Err(AppError::new(ErrorCode::InvalidInput, "The sign-in name is not valid."));
        }
        // The profile in use when the form was sent, whatever happens while the server answers.
        let profile = state.profile_id();
        let credentials =
            Credentials { provider, instance_url: &instance_url, login: login.as_deref(), token: token(token_value)? };
        let (instance, user) =
            accounts::verify(&credentials).map_err(|error| AppError::from(error).from_provider(provider))?;
        let storage = if session_only { TokenStorage::Session } else { TokenStorage::Keyring };
        let store = state.store()?;
        Ok(accounts::save(&store, profile, &state.secrets, &credentials, &instance, &user, storage, now())?)
    })
    .await
}

#[tauri::command]
pub async fn hosting_account_status(state: State<'_, AppState>, id: i64) -> Result<AccountStatus, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let found = {
            let store = state.store()?;
            accounts::hosting(&store, &state.secrets, id)
        };
        match found {
            Ok((account, hosting)) => {
                hosting.status().map_err(|error| AppError::from(error).from_provider(account.provider))
            }
            Err(accounts::AccountError::NoToken) => Ok(AccountStatus::NoToken),
            Err(error) => Err(error.into()),
        }
    })
    .await
}

/// Disconnects an account: its token is deleted first (GL-SEC-7).
#[tauri::command]
pub async fn hosting_account_remove(state: State<'_, AppState>, id: i64) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let store = state.store()?;
        Ok(accounts::remove(&store, &state.secrets, state.profile_id(), id)?)
    })
    .await
}

/// An avatar from the provider as a `data:` URL.
#[tauri::command]
pub async fn hosting_avatar(state: State<'_, AppState>, id: i64, url: String) -> Result<String, AppError> {
    request(state, id, move |hosting, _| Ok(data_url(hosting.image(&url)?))).await
}

/// A commit author's picture from the account's server (by e-mail), as a
/// `data:` URL; `None` when the provider has none.
#[tauri::command]
pub async fn hosting_author_avatar(
    state: State<'_, AppState>,
    id: i64,
    email: String,
) -> Result<Option<String>, AppError> {
    request(state, id, move |hosting, _| Ok(hosting.author_avatar(&email)?.map(data_url))).await
}

/// The user's projects, matching `search` (GL-PROJ-1).
#[tauri::command]
pub async fn hosting_projects(
    state: State<'_, AppState>,
    id: i64,
    search: String,
    page: u32,
) -> Result<Paged<Project>, AppError> {
    request(state, id, move |hosting, _| hosting.projects(&search, page)).await
}

/// Top-level groups (organisations, workspaces), or subgroups of `parent`
/// (GL-PROJ-2).
#[tauri::command]
pub async fn hosting_groups(
    state: State<'_, AppState>,
    id: i64,
    parent: Option<String>,
    page: u32,
) -> Result<Paged<Group>, AppError> {
    request(state, id, move |hosting, _| hosting.groups(parent.as_deref(), page)).await
}

#[tauri::command]
pub async fn hosting_group_projects(
    state: State<'_, AppState>,
    id: i64,
    group: String,
    page: u32,
) -> Result<Paged<Project>, AppError> {
    request(state, id, move |hosting, _| hosting.group_projects(&group, page)).await
}

/// A project with its branches, tags and members (GL-PROJ-3, 6, 7).
#[tauri::command]
pub async fn hosting_project(state: State<'_, AppState>, id: i64, project: String) -> Result<ProjectDetails, AppError> {
    request(state, id, move |hosting, _| hosting.project_details(&project)).await
}

/// What the providers know of a local repository: its remotes on connected
/// servers and the project of the first one (GL-PROJ-5). A provider failure
/// leaves the remotes known and the project unknown (GL-API-9).
#[tauri::command]
pub async fn hosting_repo(state: State<'_, AppState>, path: String) -> Result<RepoHosting, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let root = super::absolute_path(&path)?;
        let git = state.git()?;
        let remotes = gitmamoru_core::git::remotes::list(&git, &root)?;
        let accounts = state.store()?.list_accounts(state.profile_id())?;
        let found = links::hosted_remotes(&remotes, &accounts);
        let hosted = found
            .iter()
            .map(|(name, account, _)| HostedRemote { name: name.clone(), provider: account.provider })
            .collect();
        let mut link = None;
        for (remote, account, project_path) in &found {
            let Ok(Some(token)) = state.secrets.get(&account.secret_ref, account.storage) else { continue };
            let Ok(hosting) = Hosting::for_account(account, token) else { continue };
            if let Ok(Some(project)) = hosting.find_project(project_path) {
                link = Some(RepoLink {
                    account_id: account.id,
                    provider: account.provider,
                    remote: remote.clone(),
                    project,
                });
                break;
            }
        }
        Ok(RepoHosting { remotes: hosted, link })
    })
    .await
}

/// A project's merge requests or pull requests (GL-MR-1).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn hosting_merge_requests(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    mr_state: MrState,
    scope: MrScope,
    search: String,
    page: u32,
) -> Result<Paged<MergeRequest>, AppError> {
    request(state, id, move |hosting, account| {
        hosting.merge_requests(&project, mr_state, scope, &search, me(account), page)
    })
    .await
}

/// One merge request with its approvals (GL-MR-4, GL-MR-5).
#[tauri::command]
pub async fn hosting_merge_request(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
) -> Result<MergeRequestView, AppError> {
    request(state, id, move |hosting, account| hosting.merge_request(&project, iid, me(account))).await
}

#[tauri::command]
pub async fn hosting_mr_commits(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
) -> Result<Vec<MrCommit>, AppError> {
    request(state, id, move |hosting, _| hosting.mr_commits(&project, iid)).await
}

#[tauri::command]
pub async fn hosting_mr_files(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
) -> Result<Vec<MrFile>, AppError> {
    request(state, id, move |hosting, _| hosting.mr_files(&project, iid)).await
}

/// Its changes as the provider shows them by default: the merge result
/// against the target branch. `None` when there is no current merge result.
#[tauri::command]
pub async fn hosting_mr_head_files(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
    head_sha: String,
) -> Result<Option<HeadChanges>, AppError> {
    request(state, id, move |hosting, _| hosting.mr_head_files(&project, iid, &head_sha)).await
}

/// Opens a merge request (GL-MR-2).
#[tauri::command]
pub async fn hosting_mr_create(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    fields: MrFields,
) -> Result<MergeRequest, AppError> {
    request(state, id, move |hosting, _| hosting.mr_create(&project, &fields)).await
}

/// Changes a merge request (GL-MR-2, GL-MR-3).
#[tauri::command]
pub async fn hosting_mr_update(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
    fields: MrFields,
) -> Result<MergeRequest, AppError> {
    request(state, id, move |hosting, _| hosting.mr_update(&project, iid, &fields)).await
}

/// Closes or reopens a merge request (GL-MR-8).
#[tauri::command]
pub async fn hosting_mr_set_open(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
    open: bool,
) -> Result<MergeRequest, AppError> {
    request(state, id, move |hosting, _| hosting.mr_set_open(&project, iid, open)).await
}

/// Approves a merge request or takes the approval back (GL-MR-6).
#[tauri::command]
pub async fn hosting_mr_approve(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
    approve: bool,
) -> Result<(), AppError> {
    request(state, id, move |hosting, _| hosting.mr_approve(&project, iid, approve)).await
}

/// Merges a merge request (GL-MR-7).
#[tauri::command]
pub async fn hosting_mr_merge(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
    options: MergeOptions,
) -> Result<MergeRequest, AppError> {
    request(state, id, move |hosting, _| hosting.mr_merge(&project, iid, &options)).await
}

/// The project's labels (GL-MR-3).
#[tauri::command]
pub async fn hosting_project_labels(
    state: State<'_, AppState>,
    id: i64,
    project: String,
) -> Result<Vec<ProjectLabel>, AppError> {
    request(state, id, move |hosting, _| hosting.labels(&project)).await
}

/// People of the project matching `search`, to assign or ask for a review (GL-MR-3).
#[tauri::command]
pub async fn hosting_project_users(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    search: String,
) -> Result<Vec<User>, AppError> {
    request(state, id, move |hosting, _| hosting.users(&project, &search)).await
}

/// A project's issues (GL-ISS-1).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn hosting_issues(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    issue_state: IssueState,
    scope: IssueScope,
    search: String,
    page: u32,
) -> Result<Paged<Issue>, AppError> {
    request(state, id, move |hosting, account| hosting.issues(&project, issue_state, scope, &search, me(account), page))
        .await
}

/// One issue (GL-ISS-5).
#[tauri::command]
pub async fn hosting_issue(state: State<'_, AppState>, id: i64, project: String, iid: u64) -> Result<Issue, AppError> {
    request(state, id, move |hosting, _| hosting.issue(&project, iid)).await
}

/// Its comments (GL-ISS-4).
#[tauri::command]
pub async fn hosting_issue_notes(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
) -> Result<Vec<Note>, AppError> {
    request(state, id, move |hosting, _| hosting.issue_notes(&project, iid)).await
}

#[tauri::command]
pub async fn hosting_issue_note_add(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
    body: String,
) -> Result<Note, AppError> {
    request(state, id, move |hosting, _| hosting.issue_note_add(&project, iid, &body)).await
}

#[tauri::command]
pub async fn hosting_issue_create(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    fields: IssueFields,
) -> Result<Issue, AppError> {
    request(state, id, move |hosting, _| hosting.issue_create(&project, &fields)).await
}

#[tauri::command]
pub async fn hosting_issue_update(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
    fields: IssueFields,
) -> Result<Issue, AppError> {
    request(state, id, move |hosting, _| hosting.issue_update(&project, iid, &fields)).await
}

#[tauri::command]
pub async fn hosting_issue_set_open(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    iid: u64,
    open: bool,
) -> Result<Issue, AppError> {
    request(state, id, move |hosting, _| hosting.issue_set_open(&project, iid, open)).await
}

/// A project's CI runs, of one branch or tag when `git_ref` is given (GL-CI-1).
#[tauri::command]
pub async fn hosting_pipelines(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    git_ref: Option<String>,
    page: u32,
) -> Result<Paged<Pipeline>, AppError> {
    request(state, id, move |hosting, _| hosting.pipelines(&project, git_ref.as_deref(), page)).await
}

/// One CI run and its jobs (GL-CI-1, 2).
#[tauri::command]
pub async fn hosting_pipeline(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    pipeline: String,
) -> Result<PipelineView, AppError> {
    request(state, id, move |hosting, _| hosting.pipeline(&project, &pipeline)).await
}

/// A job's log, cleaned for reading (GL-CI-3).
#[tauri::command]
pub async fn hosting_job_log(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    pipeline: String,
    job: String,
) -> Result<String, AppError> {
    request(state, id, move |hosting, _| hosting.job_log(&project, &pipeline, &job)).await
}

/// Runs CI for a branch or tag (GL-CI-4); the run, when the provider shows
/// it already.
#[tauri::command]
pub async fn hosting_pipeline_run(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    git_ref: String,
) -> Result<Option<Pipeline>, AppError> {
    request(state, id, move |hosting, _| hosting.pipeline_run(&project, &git_ref)).await
}

/// Retries or cancels a CI run (GL-CI-5).
#[tauri::command]
pub async fn hosting_pipeline_action(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    pipeline: String,
    action: CiAction,
) -> Result<(), AppError> {
    request(state, id, move |hosting, _| hosting.pipeline_action(&project, &pipeline, action)).await
}

/// Retries, cancels or plays a job (GL-CI-5).
#[tauri::command]
pub async fn hosting_job_action(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    job: String,
    action: CiAction,
) -> Result<(), AppError> {
    request(state, id, move |hosting, _| hosting.job_action(&project, &job, action)).await
}

/// A project's releases (GL-REL-1).
#[tauri::command]
pub async fn hosting_releases(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    page: u32,
) -> Result<Paged<Release>, AppError> {
    request(state, id, move |hosting, _| hosting.releases(&project, page)).await
}

/// The release of a tag (GL-REL-1, 3).
#[tauri::command]
pub async fn hosting_release(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    tag: String,
) -> Result<Release, AppError> {
    request(state, id, move |hosting, _| hosting.release(&project, &tag)).await
}

/// Creates a release (GL-REL-2).
#[tauri::command]
pub async fn hosting_release_create(
    state: State<'_, AppState>,
    id: i64,
    project: String,
    release: NewRelease,
) -> Result<Release, AppError> {
    request(state, id, move |hosting, _| hosting.release_create(&project, &release)).await
}
