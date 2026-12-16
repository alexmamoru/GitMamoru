//! One client for an account of any provider: each call goes to the
//! provider's own module and comes back in the shared model (PRV-1). A
//! provider without a feature answers [`ProviderError::Unsupported`] (PRV-2).

use super::ProviderKind;
use super::accounts::AccountStatus;
use super::error::ProviderError;
use super::github;
use super::github::client::GithubClient;
use super::gitlab;
use super::gitlab::client::GitlabClient;
use super::model::{
    CiAction, Group, HeadChanges, Issue, IssueFields, IssueScope, IssueState, MergeOptions, MergeRequest,
    MergeRequestView, MrCommit, MrFields, MrFile, MrScope, MrState, NewRelease, Note, Paged, Pipeline, PipelineView,
    Project, ProjectDetails, ProjectLabel, Release, User,
};
use crate::security::secrets::Token;
use crate::store::accounts::Account;

pub enum Hosting {
    Gitlab(GitlabClient),
    Github(GithubClient),
}

impl Hosting {
    /// A client for a server of `provider`; `login` is the name the API signs
    /// in with where the token alone is not enough (Bitbucket).
    pub fn connect(
        provider: ProviderKind,
        instance_url: &str,
        _login: Option<&str>,
        token: Token,
    ) -> Result<Self, ProviderError> {
        match provider {
            ProviderKind::Gitlab => Ok(Self::Gitlab(GitlabClient::new(instance_url, token)?)),
            ProviderKind::Github => Ok(Self::Github(GithubClient::new(instance_url, token)?)),
            ProviderKind::Bitbucket => Err(ProviderError::Unsupported),
        }
    }

    pub fn for_account(account: &Account, token: Token) -> Result<Self, ProviderError> {
        Self::connect(account.provider, &account.instance_url, account.login.as_deref(), token)
    }

    pub fn provider(&self) -> ProviderKind {
        match self {
            Self::Gitlab(_) => ProviderKind::Gitlab,
            Self::Github(_) => ProviderKind::Github,
        }
    }

    /// The server's web address, e.g. `https://gitlab.com`.
    pub fn instance(&self) -> &str {
        match self {
            Self::Gitlab(client) => client.instance(),
            Self::Github(client) => client.instance(),
        }
    }

    /// The user the token belongs to (GL-ACC-6).
    pub fn current_user(&self) -> Result<User, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::accounts::current_user(client),
            Self::Github(client) => github::accounts::current_user(client),
        }
    }

    /// How the account is doing (GL-ACC-7, 8).
    pub fn status(&self) -> Result<AccountStatus, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::accounts::status(client),
            Self::Github(client) => github::accounts::status(client),
        }
    }

    /// An avatar image (type and bytes); relative paths are on the server.
    pub fn image(&self, url: &str) -> Result<(String, Vec<u8>), ProviderError> {
        match self {
            Self::Gitlab(client) => client.image(url),
            Self::Github(client) => client.image(url),
        }
    }

    /// The picture of a commit author's e-mail, when the provider has one.
    pub fn author_avatar(&self, email: &str) -> Result<Option<(String, Vec<u8>)>, ProviderError> {
        let email = email.trim();
        if email.is_empty() || !email.contains('@') || email.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Ok(None);
        }
        let url = match self {
            Self::Gitlab(client) => gitlab::accounts::avatar_for_email(client, email, 80)?,
            Self::Github(_) => None,
        };
        url.map(|url| self.image(&url)).transpose()
    }

    // Projects (GL-PROJ-1..7).

    pub fn projects(&self, search: &str, page: u32) -> Result<Paged<Project>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::projects::list(client, search, page),
            Self::Github(client) => github::projects::list(client, search, page),
        }
    }

    /// Top-level groups (organisations, workspaces), or subgroups of `parent`.
    pub fn groups(&self, parent: Option<&str>, page: u32) -> Result<Paged<Group>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::projects::groups(client, parent, page),
            Self::Github(client) => github::projects::groups(client, parent, page),
        }
    }

    pub fn group_projects(&self, group: &str, page: u32) -> Result<Paged<Project>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::projects::group_projects(client, group, page),
            Self::Github(client) => github::projects::group_projects(client, group, page),
        }
    }

    pub fn project_details(&self, project: &str) -> Result<ProjectDetails, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::projects::details(client, project),
            Self::Github(client) => github::projects::details(client, project),
        }
    }

    /// The project at `path` on the server (GL-PROJ-5); `None` when the user
    /// cannot see it.
    pub fn find_project(&self, path: &str) -> Result<Option<Project>, ProviderError> {
        let found = match self {
            Self::Gitlab(client) => gitlab::projects::project(client, path),
            Self::Github(client) => github::projects::project(client, path),
        };
        match found {
            Ok(project) => Ok(Some(project)),
            Err(ProviderError::NotFound | ProviderError::Forbidden(_) | ProviderError::InvalidInput(_)) => Ok(None),
            Err(error) => Err(error),
        }
    }

    // Merge requests and pull requests (GL-MR-1..8).

    #[allow(clippy::too_many_arguments)]
    pub fn merge_requests(
        &self,
        project: &str,
        state: MrState,
        scope: MrScope,
        search: &str,
        me: &str,
        page: u32,
    ) -> Result<Paged<MergeRequest>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::list(client, project, state, scope, search, me, page),
            Self::Github(client) => github::pulls::list(client, project, state, scope, search, me, page),
        }
    }

    /// One merge request with its approvals; approvals are extra, so a
    /// failure to read them leaves them unknown.
    pub fn merge_request(&self, project: &str, iid: u64, me: &str) -> Result<MergeRequestView, ProviderError> {
        match self {
            Self::Gitlab(client) => {
                let details = gitlab::merge_requests::details(client, project, iid)?;
                let approvals = gitlab::merge_requests::approvals(client, project, iid).ok().flatten();
                Ok(MergeRequestView { details, approvals })
            }
            Self::Github(client) => github::pulls::view(client, project, iid, me),
        }
    }

    pub fn mr_commits(&self, project: &str, iid: u64) -> Result<Vec<MrCommit>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::commits(client, project, iid),
            Self::Github(client) => github::pulls::commits(client, project, iid),
        }
    }

    pub fn mr_files(&self, project: &str, iid: u64) -> Result<Vec<MrFile>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::files(client, project, iid),
            Self::Github(client) => github::pulls::files(client, project, iid),
        }
    }

    pub fn mr_head_files(&self, project: &str, iid: u64, head_sha: &str) -> Result<Option<HeadChanges>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::head_files(client, project, iid, head_sha),
            Self::Github(_) => Ok(None),
        }
    }

    pub fn mr_create(&self, project: &str, fields: &MrFields) -> Result<MergeRequest, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::create(client, project, fields),
            Self::Github(client) => github::pulls::create(client, project, fields),
        }
    }

    pub fn mr_update(&self, project: &str, iid: u64, fields: &MrFields) -> Result<MergeRequest, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::update(client, project, iid, fields),
            Self::Github(client) => github::pulls::update(client, project, iid, fields),
        }
    }

    pub fn mr_set_open(&self, project: &str, iid: u64, open: bool) -> Result<MergeRequest, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::set_open(client, project, iid, open),
            Self::Github(client) => github::pulls::set_open(client, project, iid, open),
        }
    }

    pub fn mr_approve(&self, project: &str, iid: u64, approve: bool) -> Result<(), ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::approve(client, project, iid, approve),
            Self::Github(client) => github::pulls::approve(client, project, iid, approve),
        }
    }

    pub fn mr_merge(&self, project: &str, iid: u64, options: &MergeOptions) -> Result<MergeRequest, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::merge(client, project, iid, options),
            Self::Github(client) => github::pulls::merge(client, project, iid, options),
        }
    }

    pub fn labels(&self, project: &str) -> Result<Vec<ProjectLabel>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::labels(client, project),
            Self::Github(client) => github::pulls::labels(client, project),
        }
    }

    /// People who can be assigned or asked for a review, matching `search`.
    pub fn users(&self, project: &str, search: &str) -> Result<Vec<User>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::merge_requests::users(client, project, search),
            Self::Github(client) => github::pulls::users(client, project, search),
        }
    }

    // Issues (GL-ISS-1..5).

    pub fn issues(
        &self,
        project: &str,
        state: IssueState,
        scope: IssueScope,
        search: &str,
        me: &str,
        page: u32,
    ) -> Result<Paged<Issue>, ProviderError> {
        match self {
            Self::Gitlab(client) => {
                let _ = me;
                gitlab::issues::list(client, project, state, scope, search, page)
            }
            Self::Github(client) => github::issues::list(client, project, state, scope, search, me, page),
        }
    }

    pub fn issue(&self, project: &str, iid: u64) -> Result<Issue, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::issues::details(client, project, iid),
            Self::Github(client) => github::issues::details(client, project, iid),
        }
    }

    pub fn issue_notes(&self, project: &str, iid: u64) -> Result<Vec<Note>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::issues::notes(client, project, iid),
            Self::Github(client) => github::issues::notes(client, project, iid),
        }
    }

    pub fn issue_note_add(&self, project: &str, iid: u64, body: &str) -> Result<Note, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::issues::add_note(client, project, iid, body),
            Self::Github(client) => github::issues::add_note(client, project, iid, body),
        }
    }

    pub fn issue_create(&self, project: &str, fields: &IssueFields) -> Result<Issue, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::issues::create(client, project, fields),
            Self::Github(client) => github::issues::create(client, project, fields),
        }
    }

    pub fn issue_update(&self, project: &str, iid: u64, fields: &IssueFields) -> Result<Issue, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::issues::update(client, project, iid, fields),
            Self::Github(client) => github::issues::update(client, project, iid, fields),
        }
    }

    pub fn issue_set_open(&self, project: &str, iid: u64, open: bool) -> Result<Issue, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::issues::set_open(client, project, iid, open),
            Self::Github(client) => github::issues::set_open(client, project, iid, open),
        }
    }

    // CI (GL-CI-1..5).

    pub fn pipelines(&self, project: &str, git_ref: Option<&str>, page: u32) -> Result<Paged<Pipeline>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::pipelines::list(client, project, git_ref, page),
            Self::Github(client) => github::actions::list(client, project, git_ref, page),
        }
    }

    pub fn pipeline(&self, project: &str, id: &str) -> Result<PipelineView, ProviderError> {
        match self {
            Self::Gitlab(client) => Ok(PipelineView {
                pipeline: gitlab::pipelines::details(client, project, id)?,
                jobs: gitlab::pipelines::jobs(client, project, id)?,
            }),
            Self::Github(client) => {
                let pipeline = github::actions::details(client, project, id)?;
                let workflow = pipeline.name.clone().unwrap_or_default();
                let jobs = github::actions::jobs(client, project, id, &workflow)?;
                Ok(PipelineView { pipeline, jobs })
            }
        }
    }

    pub fn job_log(&self, project: &str, job: &str) -> Result<String, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::pipelines::log(client, project, job),
            Self::Github(client) => github::actions::log(client, project, job),
        }
    }

    /// Starts CI for a branch or tag; the run when the provider shows it
    /// already (GitHub may not yet).
    pub fn pipeline_run(&self, project: &str, git_ref: &str) -> Result<Option<Pipeline>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::pipelines::run(client, project, git_ref).map(Some),
            Self::Github(client) => github::actions::run(client, project, git_ref),
        }
    }

    pub fn pipeline_action(&self, project: &str, id: &str, action: CiAction) -> Result<(), ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::pipelines::pipeline_action(client, project, id, action),
            Self::Github(client) => github::actions::run_action(client, project, id, action),
        }
    }

    pub fn job_action(&self, project: &str, job: &str, action: CiAction) -> Result<(), ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::pipelines::job_action(client, project, job, action),
            Self::Github(client) => github::actions::job_action(client, project, job, action),
        }
    }

    // Releases (GL-REL-1..3).

    pub fn releases(&self, project: &str, page: u32) -> Result<Paged<Release>, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::releases::list(client, project, page),
            Self::Github(client) => github::releases::list(client, project, page),
        }
    }

    pub fn release(&self, project: &str, tag: &str) -> Result<Release, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::releases::details(client, project, tag),
            Self::Github(client) => github::releases::details(client, project, tag),
        }
    }

    pub fn release_create(&self, project: &str, release: &NewRelease) -> Result<Release, ProviderError> {
        match self {
            Self::Gitlab(client) => gitlab::releases::create(client, project, release),
            Self::Github(client) => github::releases::create(client, project, release),
        }
    }
}
