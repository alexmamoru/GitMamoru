//! The provider-neutral model (PRV-1): projects, merge requests (pull
//! requests on GitHub and Bitbucket), issues, CI runs and releases, as the
//! frontend shows them.
//!
//! GitLab's REST answers are read straight into these types (their field
//! names are GitLab's, in snake case); GitHub and Bitbucket map their own
//! answers into them. Ids are strings where a provider uses non-numbers
//! (Bitbucket's UUIDs, GitHub's `owner/repo`); numbers that people see
//! (`!12`, `#12`) stay numbers.

use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

use super::error::ProviderError;

/// Reads an id given as a number or a string.
pub(crate) fn id_string<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Id {
        Number(u64),
        Text(String),
    }
    Ok(match Id::deserialize(deserializer)? {
        Id::Number(number) => number.to_string(),
        Id::Text(text) => text,
    })
}

/// The same for an optional id.
pub(crate) fn id_option<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<String>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Id {
        Number(u64),
        Text(String),
    }
    Ok(Option::<Id>::deserialize(deserializer)?.map(|id| match id {
        Id::Number(number) => number.to_string(),
        Id::Text(text) => text,
    }))
}

/// Checks a project key before it goes into a URL: GitLab's numeric id, or
/// `owner/repo` (GitHub), `workspace/repo` (Bitbucket). No empty, `.` or `..`
/// segments, only characters a project path can have.
pub fn check_project_key(key: &str) -> Result<(), ProviderError> {
    let valid = !key.is_empty()
        && key.split('/').all(|segment| {
            !segment.is_empty()
                && segment != "."
                && segment != ".."
                && segment.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~'))
        });
    if valid { Ok(()) } else { Err(ProviderError::InvalidInput("invalid project")) }
}

/// One page of a list for the frontend (GL-API-2).
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Paged<T: TS> {
    pub items: Vec<T>,
    pub next: Option<u32>,
    pub total: Option<u32>,
}

impl<T: TS> From<super::http::Page<T>> for Paged<T> {
    fn from(page: super::http::Page<T>) -> Self {
        Self { items: page.items, next: page.next, total: page.total }
    }
}

/// A person on the provider.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct User {
    #[serde(deserialize_with = "id_string")]
    pub id: String,
    pub username: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub web_url: Option<String>,
}

/// What is known of the token itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct TokenInfo {
    /// Empty when the provider does not say.
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub scopes: Vec<String>,
    /// `YYYY-MM-DD`, or none for a token that does not expire (or unknown).
    #[serde(default)]
    pub expires_at: Option<String>,
    #[serde(default)]
    pub active: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Namespace {
    #[serde(deserialize_with = "id_string")]
    pub id: String,
    pub name: String,
    pub full_path: String,
    /// `user` or `group` (organisation, workspace).
    pub kind: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Project {
    /// The key the API knows it by: GitLab's id, `owner/repo` elsewhere.
    #[serde(deserialize_with = "id_string")]
    pub id: String,
    pub name: String,
    pub name_with_namespace: String,
    pub path_with_namespace: String,
    #[serde(default)]
    pub description: Option<String>,
    pub web_url: String,
    #[serde(default)]
    pub ssh_url_to_repo: Option<String>,
    #[serde(default)]
    pub http_url_to_repo: Option<String>,
    #[serde(default)]
    pub default_branch: Option<String>,
    /// `private`, `internal` or `public`.
    #[serde(default)]
    pub visibility: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub star_count: u32,
    #[serde(default)]
    pub last_activity_at: Option<String>,
    #[serde(default)]
    pub archived: bool,
    pub namespace: Namespace,
    /// Whether the project's issue tracker is on; `None` when not said.
    #[serde(default)]
    pub issues_enabled: Option<bool>,
}

/// A group (GitLab), organisation (GitHub) or workspace (Bitbucket).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Group {
    #[serde(deserialize_with = "id_string")]
    pub id: String,
    pub name: String,
    pub full_path: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default, deserialize_with = "id_option")]
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ProjectRef {
    pub name: String,
    #[serde(default)]
    pub default: bool,
    #[serde(default)]
    pub protected: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Member {
    #[serde(deserialize_with = "id_string")]
    pub id: String,
    pub username: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
    /// GitLab's levels: 10 guest, 20 reporter, 30 developer, 40 maintainer,
    /// 50 owner. Other providers' roles are mapped onto them.
    #[serde(default)]
    pub access_level: u32,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ProjectDetails {
    pub project: Project,
    pub branches: Vec<ProjectRef>,
    pub tags: Vec<ProjectRef>,
    /// `None` when the provider does not show members to this user.
    pub members: Option<Vec<Member>>,
}

/// A merge request (GitLab) or pull request (GitHub, Bitbucket) as listed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MergeRequest {
    #[ts(type = "number")]
    pub id: u64,
    /// The number shown as `!iid` (GitLab) or `#iid`.
    #[ts(type = "number")]
    pub iid: u64,
    #[serde(deserialize_with = "id_string")]
    pub project_id: String,
    pub title: String,
    /// `opened`, `closed`, `locked` or `merged`.
    pub state: String,
    #[serde(default)]
    pub draft: bool,
    pub author: User,
    pub source_branch: String,
    pub target_branch: String,
    #[serde(default, deserialize_with = "id_option")]
    pub source_project_id: Option<String>,
    #[serde(default, deserialize_with = "id_option")]
    pub target_project_id: Option<String>,
    pub web_url: String,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(default)]
    pub user_notes_count: u32,
    #[serde(default)]
    pub has_conflicts: bool,
    /// GitLab's words: `mergeable`, `ci_must_pass`, `not_approved`,
    /// `conflict`, `checking`, …; other providers' states are mapped onto them.
    #[serde(default)]
    pub detailed_merge_status: Option<String>,
    #[serde(default)]
    pub assignees: Vec<User>,
    #[serde(default)]
    pub reviewers: Vec<User>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct PipelineInfo {
    #[serde(deserialize_with = "id_string")]
    pub id: String,
    /// `success`, `failed`, `running`, `pending`, `canceled`, `skipped`, `manual`, …
    pub status: String,
    #[serde(default)]
    pub web_url: Option<String>,
}

/// The commits a merge request compares: its changes are `base..head`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct DiffRefs {
    pub base_sha: String,
    pub head_sha: String,
    pub start_sha: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MergeRequestDetails {
    #[serde(flatten)]
    #[ts(flatten)]
    pub summary: MergeRequest,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub head_pipeline: Option<PipelineInfo>,
    #[serde(default)]
    pub diff_refs: Option<DiffRefs>,
    /// A count as text ("12", or "1000+").
    #[serde(default)]
    pub changes_count: Option<String>,
    #[serde(default)]
    pub merged_by: Option<User>,
    #[serde(default)]
    pub merged_at: Option<String>,
    #[serde(default)]
    pub closed_at: Option<String>,
    #[serde(default)]
    pub sha: Option<String>,
    #[serde(default)]
    pub merge_commit_sha: Option<String>,
    /// Squash the commits when merging (the author's choice).
    #[serde(default)]
    pub squash: bool,
    /// Delete the source branch when merging (the author's choice).
    #[serde(default)]
    pub force_remove_source_branch: Option<bool>,
    /// What the current user may do (GL-API-11).
    #[serde(default)]
    pub user: Option<MrPermissions>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MrPermissions {
    #[serde(default)]
    pub can_merge: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MrCommit {
    pub id: String,
    pub short_id: String,
    pub title: String,
    #[serde(default)]
    pub author_name: String,
    #[serde(default)]
    pub author_email: String,
    #[serde(default)]
    pub authored_date: Option<String>,
}

/// A changed file of a merge request (its diff is read locally, or not shown).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct MrFile {
    pub old_path: String,
    pub new_path: String,
    #[serde(default)]
    pub new_file: bool,
    #[serde(default)]
    pub renamed_file: bool,
    #[serde(default)]
    pub deleted_file: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Approvals {
    pub approved: bool,
    pub approvals_required: u32,
    pub approvals_left: u32,
    pub approved_by: Vec<User>,
    /// Whether the current user may approve; `None` when the server does not say.
    pub user_can_approve: Option<bool>,
    pub user_has_approved: Option<bool>,
}

/// One merge request with its approvals, as the frontend shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MergeRequestView {
    pub details: MergeRequestDetails,
    pub approvals: Option<Approvals>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum MrState {
    Opened,
    Merged,
    Closed,
    All,
}

/// Whose merge requests: everyone's, or the user's in some role.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum MrScope {
    All,
    CreatedByMe,
    AssignedToMe,
    ReviewRequested,
}

/// The changes as the provider shows them by default: the merge result
/// against the target branch it was made from. Unlike `base..head`, changes
/// the target already has (through another merge) are left out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HeadChanges {
    /// The target branch's commit the merge result was made on.
    pub target_sha: String,
    pub files: Vec<MrFile>,
}

/// A label of the project, for choosing labels (GL-MR-3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ProjectLabel {
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub text_color: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

/// What a new merge request, or an edit of one, says (GL-MR-2, GL-MR-3).
/// For an edit, `None` leaves a field as it is.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MrFields {
    pub source_branch: Option<String>,
    pub target_branch: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub assignee_ids: Option<Vec<String>>,
    pub reviewer_ids: Option<Vec<String>>,
    pub labels: Option<Vec<String>>,
    pub remove_source_branch: Option<bool>,
    pub squash: Option<bool>,
    /// Open it as a draft (only when creating).
    #[serde(default)]
    pub draft: Option<bool>,
}

impl MrFields {
    /// Checks the fields before they are sent.
    pub fn check(&self, creating: bool) -> Result<(), ProviderError> {
        let bad = |text: &Option<String>| {
            text.as_deref().is_some_and(|t| t.trim().is_empty() || t.chars().any(char::is_control))
        };
        if creating && (self.source_branch.is_none() || self.target_branch.is_none() || self.title.is_none()) {
            return Err(ProviderError::InvalidInput(
                "a merge request needs a source branch, a target branch and a title",
            ));
        }
        if bad(&self.source_branch) || bad(&self.target_branch) || bad(&self.title) {
            return Err(ProviderError::InvalidInput("invalid branch or title"));
        }
        if self.labels.as_ref().is_some_and(|labels| labels.iter().any(|l| l.contains(','))) {
            return Err(ProviderError::InvalidInput("a label name cannot contain a comma"));
        }
        Ok(())
    }
}

/// How a merge request is merged (GL-MR-7).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum MergeMethod {
    /// A merge commit.
    Merge,
    /// One commit with all the changes.
    Squash,
    /// The commits put on the target (GitHub's rebase, Bitbucket's fast-forward).
    Rebase,
}

/// How to merge (GL-MR-7).
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MergeOptions {
    pub squash: bool,
    pub should_remove_source_branch: bool,
    /// The head the user saw; the provider refuses the merge if the branch moved since.
    pub sha: Option<String>,
    /// Where the provider lets the user choose (GitHub, Bitbucket); GitLab
    /// uses the project's method and `squash`.
    #[serde(default)]
    pub method: Option<MergeMethod>,
}

impl MergeOptions {
    /// The method for providers that ask for one.
    pub fn method(&self) -> MergeMethod {
        self.method.unwrap_or(if self.squash { MergeMethod::Squash } else { MergeMethod::Merge })
    }

    pub fn check(&self) -> Result<(), ProviderError> {
        if self.sha.as_deref().is_some_and(|sha| !crate::git::is_object_id(sha)) {
            return Err(ProviderError::InvalidInput("invalid commit id"));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Milestone {
    pub title: String,
}

/// An issue as listed and as shown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Issue {
    #[ts(type = "number")]
    pub id: u64,
    /// The number shown as `#iid`.
    #[ts(type = "number")]
    pub iid: u64,
    #[serde(deserialize_with = "id_string")]
    pub project_id: String,
    pub title: String,
    /// `opened` or `closed`.
    pub state: String,
    #[serde(default)]
    pub description: Option<String>,
    pub author: User,
    #[serde(default)]
    pub assignees: Vec<User>,
    #[serde(default)]
    pub labels: Vec<String>,
    pub web_url: String,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub closed_at: Option<String>,
    #[serde(default)]
    pub user_notes_count: u32,
    #[serde(default)]
    pub confidential: bool,
    #[serde(default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub milestone: Option<Milestone>,
}

/// A comment, or a system note such as "changed the title".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Note {
    #[ts(type = "number")]
    pub id: u64,
    pub body: String,
    pub author: User,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub system: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum IssueState {
    Opened,
    Closed,
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum IssueScope {
    All,
    CreatedByMe,
    AssignedToMe,
}

/// What a new issue, or an edit of one, says (GL-ISS-2, 3). For an edit,
/// `None` leaves a field as it is.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IssueFields {
    pub title: Option<String>,
    pub description: Option<String>,
    pub assignee_ids: Option<Vec<String>>,
    pub labels: Option<Vec<String>>,
    pub confidential: Option<bool>,
    /// `YYYY-MM-DD`, or empty to clear it.
    pub due_date: Option<String>,
}

impl IssueFields {
    /// Checks the fields; gives the trimmed title and due date.
    pub fn check(&self, creating: bool) -> Result<(Option<&str>, Option<&str>), ProviderError> {
        let title = self.title.as_deref().map(str::trim);
        if creating && title.is_none_or(str::is_empty) {
            return Err(ProviderError::InvalidInput("an issue needs a title"));
        }
        if title.is_some_and(|t| t.is_empty() || t.chars().any(char::is_control)) {
            return Err(ProviderError::InvalidInput("invalid title"));
        }
        if self.labels.as_ref().is_some_and(|labels| labels.iter().any(|l| l.contains(','))) {
            return Err(ProviderError::InvalidInput("a label name cannot contain a comma"));
        }
        let due = self.due_date.as_deref().map(str::trim);
        if due.is_some_and(|d| !d.is_empty() && !is_date(d)) {
            return Err(ProviderError::InvalidInput("the due date is not YYYY-MM-DD"));
        }
        Ok((title, due))
    }
}

fn is_date(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes.iter().enumerate().all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
}

/// Checks the text of a new comment.
pub fn check_comment(body: &str) -> Result<&str, ProviderError> {
    let body = body.trim();
    if body.is_empty() || body.contains('\0') {
        return Err(ProviderError::InvalidInput("the comment is empty"));
    }
    Ok(body)
}

/// A CI run: a pipeline (GitLab, Bitbucket) or workflow run (GitHub).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Pipeline {
    #[serde(deserialize_with = "id_string")]
    pub id: String,
    /// GitLab's words: `created`, `waiting_for_resource`, `preparing`,
    /// `pending`, `running`, `success`, `failed`, `canceled`, `skipped`,
    /// `manual`, `scheduled`; other providers' states are mapped onto them.
    pub status: String,
    /// The branch or tag (`ref` in GitLab's JSON).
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
    pub user: Option<User>,
    #[serde(default)]
    pub started_at: Option<String>,
    #[serde(default)]
    pub finished_at: Option<String>,
    /// Seconds.
    #[serde(default)]
    pub duration: Option<f64>,
    /// The name of the workflow (GitHub); `None` elsewhere.
    #[serde(default)]
    pub name: Option<String>,
    /// The number shown as `#n` where it is not the id (GitHub's run
    /// number, Bitbucket's build number); `None` on GitLab.
    #[serde(default)]
    #[ts(type = "number | null")]
    pub number: Option<u64>,
}

/// A job (GitLab, GitHub) or step (Bitbucket) of a CI run.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Job {
    #[serde(deserialize_with = "id_string")]
    pub id: String,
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
    pub user: Option<User>,
}

/// One CI run with its jobs, as the frontend shows it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PipelineView {
    pub pipeline: Pipeline,
    pub jobs: Vec<Job>,
}

/// What to do with a CI run or job (GL-CI-5).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CiAction {
    Retry,
    Cancel,
    /// Start a manual job.
    Play,
}

/// The ids of pipelines and jobs that are numbers (GitLab, GitHub).
pub fn number(id: &str) -> Result<u64, ProviderError> {
    id.parse().map_err(|_| ProviderError::InvalidInput("invalid id"))
}

/// Checks a branch or tag name given to the provider.
pub fn check_ref(name: &str) -> Result<&str, ProviderError> {
    let name = name.trim();
    if name.is_empty() || name.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(ProviderError::InvalidInput("invalid branch or tag"));
    }
    Ok(name)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseCommit {
    pub id: String,
    pub short_id: String,
    #[serde(default)]
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseLink {
    pub name: String,
    pub url: String,
    /// `other`, `runbook`, `image`, `package`, or none.
    #[serde(default)]
    pub link_type: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseSource {
    pub format: String,
    pub url: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseAssets {
    #[serde(default)]
    pub links: Vec<ReleaseLink>,
    #[serde(default)]
    pub sources: Vec<ReleaseSource>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct ReleaseWebLinks {
    /// The release's page.
    #[serde(default, rename(deserialize = "self"))]
    pub web: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct Release {
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub released_at: Option<String>,
    /// Released in the future (GitLab), or a pre-release (GitHub).
    #[serde(default)]
    pub upcoming_release: bool,
    #[serde(default)]
    pub author: Option<User>,
    #[serde(default)]
    pub commit: Option<ReleaseCommit>,
    #[serde(default)]
    pub assets: ReleaseAssets,
    #[serde(default, rename(deserialize = "_links"))]
    pub links: ReleaseWebLinks,
}

/// A new release (GL-REL-2). Its tag is created from `git_ref` when it does
/// not exist yet.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewRelease {
    pub tag_name: String,
    /// A branch or commit for a tag that does not exist yet.
    pub git_ref: Option<String>,
    pub name: Option<String>,
    pub description: Option<String>,
}

impl NewRelease {
    pub fn check(&self) -> Result<(), ProviderError> {
        check_tag(&self.tag_name)?;
        if self.git_ref.as_deref().is_some_and(|r| r.trim().is_empty() || r.chars().any(char::is_whitespace)) {
            return Err(ProviderError::InvalidInput("invalid branch or commit"));
        }
        Ok(())
    }
}

/// Checks a tag name given to the provider.
pub fn check_tag(tag: &str) -> Result<(), ProviderError> {
    if tag.trim().is_empty() || tag.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(ProviderError::InvalidInput("invalid tag name"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_gitlab_fields_and_sends_camel_case() {
        let user: User = serde_json::from_str(
            r#"{"id":7,"username":"ann","name":"Ann","avatar_url":"https://a/x.png","web_url":"https://g/ann","state":"active"}"#,
        )
        .unwrap();
        assert_eq!(user.id, "7");
        assert_eq!(user.avatar_url.as_deref(), Some("https://a/x.png"));
        let json = serde_json::to_string(&user).unwrap();
        assert!(
            json.contains("\"avatarUrl\"") && json.contains("\"webUrl\"") && json.contains("\"id\":\"7\""),
            "{json}"
        );
        let uuid: User = serde_json::from_str(r#"{"id":"{a-b}","username":"bo"}"#).unwrap();
        assert_eq!(uuid.id, "{a-b}");
    }

    #[test]
    fn project_keys() {
        for good in ["42", "octo/hello-world", "ws/repo.name", "a_b/c~d"] {
            assert!(check_project_key(good).is_ok(), "{good}");
        }
        for bad in ["", "..", "a/..", "a//b", "a/b?x", "a b", "/a", "a/./b", "a%2Fb"] {
            assert!(check_project_key(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn issue_fields_are_checked() {
        let fields =
            IssueFields { title: Some(" x ".into()), due_date: Some("2026-01-02".into()), ..Default::default() };
        assert_eq!(fields.check(true).unwrap(), (Some("x"), Some("2026-01-02")));
        assert!(IssueFields::default().check(true).is_err());
        let bad = IssueFields { due_date: Some("tomorrow".into()), ..Default::default() };
        assert!(bad.check(false).is_err());
    }
}
