//! Pull requests (GL-MR-1..8, PRV-5), as merge requests of the shared model.

use serde::Deserialize;

use super::client::{GithubClient, PER_PAGE, repo_path};
use super::types::{GhLabel, GhRepo, GhUser, ci_status};
use crate::providers::error::ProviderError;
use crate::providers::model::{
    Approvals, DiffRefs, MergeMethod, MergeOptions, MergeRequest, MergeRequestDetails, MergeRequestView, MrCommit,
    MrFields, MrFile, MrPermissions, MrScope, MrState, Paged, PipelineInfo, ProjectLabel, User,
};

/// Most changed files GitHub lists for one pull request.
const MAX_FILES: usize = 3000;
/// Most commits GitHub lists for one pull request.
const MAX_COMMITS: usize = 250;

#[derive(Debug, Clone, Deserialize)]
struct Branch {
    #[serde(rename = "ref")]
    name: String,
    sha: String,
    #[serde(default)]
    repo: Option<RepoName>,
}

#[derive(Debug, Clone, Deserialize)]
struct RepoName {
    full_name: String,
}

#[derive(Debug, Clone, Deserialize)]
struct Pull {
    id: u64,
    number: u64,
    title: String,
    state: String,
    #[serde(default)]
    draft: bool,
    user: GhUser,
    head: Branch,
    base: Branch,
    html_url: String,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
    #[serde(default)]
    closed_at: Option<String>,
    #[serde(default)]
    merged_at: Option<String>,
    #[serde(default)]
    labels: Vec<GhLabel>,
    #[serde(default)]
    assignees: Vec<GhUser>,
    #[serde(default)]
    requested_reviewers: Vec<GhUser>,
    // In the details only.
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    merged_by: Option<GhUser>,
    #[serde(default)]
    merge_commit_sha: Option<String>,
    #[serde(default)]
    mergeable: Option<bool>,
    #[serde(default)]
    mergeable_state: Option<String>,
    #[serde(default)]
    comments: u32,
    #[serde(default)]
    review_comments: u32,
    #[serde(default)]
    changed_files: Option<u32>,
}

/// GitHub's `mergeable_state` on GitLab's merge statuses.
fn merge_status(pull: &Pull) -> Option<String> {
    if pull.state != "open" {
        return None;
    }
    Some(
        match pull.mergeable_state.as_deref() {
            Some("clean" | "unstable" | "has_hooks") => "mergeable",
            Some("dirty") => "conflict",
            Some("behind") => "need_rebase",
            Some("blocked") => "protected",
            Some("draft") => "draft_status",
            _ => "checking",
        }
        .to_owned(),
    )
}

impl Pull {
    fn summary(&self, project: &str) -> MergeRequest {
        let state = match (self.state.as_str(), self.merged_at.is_some()) {
            ("open", _) => "opened",
            (_, true) => "merged",
            _ => "closed",
        };
        MergeRequest {
            id: self.id,
            iid: self.number,
            project_id: project.to_owned(),
            title: self.title.clone(),
            state: state.to_owned(),
            draft: self.draft,
            author: self.user.clone().into(),
            source_branch: self.head.name.clone(),
            target_branch: self.base.name.clone(),
            source_project_id: self.head.repo.as_ref().map(|r| r.full_name.clone()),
            target_project_id: self.base.repo.as_ref().map(|r| r.full_name.clone()),
            web_url: self.html_url.clone(),
            created_at: self.created_at.clone(),
            updated_at: self.updated_at.clone(),
            labels: self.labels.iter().map(|l| l.name.clone()).collect(),
            user_notes_count: self.comments + self.review_comments,
            has_conflicts: self.mergeable == Some(false) && self.mergeable_state.as_deref() == Some("dirty"),
            detailed_merge_status: merge_status(self),
            assignees: self.assignees.iter().cloned().map(Into::into).collect(),
            reviewers: self.requested_reviewers.iter().cloned().map(Into::into).collect(),
        }
    }
}

/// One page of a repository's pull requests, most recently updated first
/// (GL-MR-1). GitHub lists open, closed or all ones; merged, the user's role
/// and the search are filtered here, so a page may hold fewer.
#[allow(clippy::too_many_arguments)]
pub fn list(
    client: &GithubClient,
    project: &str,
    state: MrState,
    scope: MrScope,
    search: &str,
    me: &str,
    page: u32,
) -> Result<Paged<MergeRequest>, ProviderError> {
    let github_state = match state {
        MrState::Opened => "open",
        MrState::Merged | MrState::Closed => "closed",
        MrState::All => "all",
    };
    let query = [("state", github_state), ("sort", "updated"), ("direction", "desc")];
    let found = client.page::<Pull>(&format!("{}/pulls", repo_path(project)?), &query, page, PER_PAGE)?;
    let needle = search.trim().to_lowercase();
    let items = found
        .items
        .iter()
        .filter(|pull| match state {
            MrState::Merged => pull.merged_at.is_some(),
            MrState::Closed => pull.merged_at.is_none(),
            MrState::Opened | MrState::All => true,
        })
        .filter(|pull| match scope {
            MrScope::All => true,
            MrScope::CreatedByMe => pull.user.login == me,
            MrScope::AssignedToMe => pull.assignees.iter().any(|a| a.login == me),
            MrScope::ReviewRequested => pull.requested_reviewers.iter().any(|r| r.login == me),
        })
        .filter(|pull| {
            needle.is_empty()
                || pull.title.to_lowercase().contains(&needle)
                || pull.number.to_string() == needle.trim_start_matches('#')
        })
        .map(|pull| pull.summary(project))
        .collect();
    Ok(Paged { items, next: found.next, total: None })
}

/// The newest workflow run of a commit, as the pull request's CI state.
fn head_run(client: &GithubClient, path: &str, sha: &str) -> Option<PipelineInfo> {
    #[derive(Deserialize)]
    struct Run {
        id: u64,
        status: String,
        #[serde(default)]
        conclusion: Option<String>,
        html_url: String,
    }
    #[derive(Deserialize)]
    struct Runs {
        #[serde(default)]
        workflow_runs: Vec<Run>,
    }
    let runs: Runs = client.get(&format!("{path}/actions/runs"), &[("head_sha", sha), ("per_page", "1")]).ok()?;
    let run = runs.workflow_runs.into_iter().next()?;
    Some(PipelineInfo {
        id: run.id.to_string(),
        status: ci_status(&run.status, run.conclusion.as_deref()),
        web_url: Some(run.html_url),
    })
}

/// One pull request with its reviews (GL-MR-4, GL-MR-5, GL-MR-6). `me` is
/// the account's login.
pub fn view(client: &GithubClient, project: &str, iid: u64, me: &str) -> Result<MergeRequestView, ProviderError> {
    #[derive(Deserialize)]
    struct Compare {
        merge_base_commit: Sha,
    }
    #[derive(Deserialize)]
    struct Sha {
        sha: String,
    }
    let path = repo_path(project)?;
    let pull: Pull = client.get(&format!("{path}/pulls/{iid}"), &[])?;
    // The commit both sides grew from: the changes are `merge base..head`.
    let base = client
        .get::<Compare>(&format!("{path}/compare/{}...{}", pull.base.sha, pull.head.sha), &[])
        .map(|c| c.merge_base_commit.sha)
        .unwrap_or_else(|_| pull.base.sha.clone());
    let repo: Option<GhRepo> = client.get(&path, &[]).ok();
    let can_merge = repo.and_then(|r| r.permissions).map(|p| p.push || p.maintain || p.admin);
    let summary = pull.summary(project);
    let details = MergeRequestDetails {
        description: pull.body.clone(),
        head_pipeline: head_run(client, &path, &pull.head.sha),
        diff_refs: Some(DiffRefs { base_sha: base.clone(), head_sha: pull.head.sha.clone(), start_sha: base }),
        changes_count: pull.changed_files.map(|n| n.to_string()),
        merged_by: pull.merged_by.clone().map(Into::into),
        merged_at: pull.merged_at.clone(),
        closed_at: pull.closed_at.clone(),
        sha: Some(pull.head.sha.clone()),
        merge_commit_sha: pull.merge_commit_sha.clone(),
        squash: false,
        force_remove_source_branch: None,
        user: can_merge.map(|can_merge| MrPermissions { can_merge }),
        summary,
    };
    let approvals = approvals(client, &path, iid, me, &pull.user.login).ok();
    Ok(MergeRequestView { details, approvals })
}

/// Who approved: each reviewer's latest decision (GL-MR-5). GitHub keeps the
/// number of approvals a branch needs in its protection rules, which only
/// administrators may read, so none is required here.
fn approvals(client: &GithubClient, path: &str, iid: u64, me: &str, author: &str) -> Result<Approvals, ProviderError> {
    #[derive(Deserialize)]
    struct Review {
        #[serde(default)]
        user: Option<GhUser>,
        state: String,
    }
    let reviews: Vec<Review> = client.all(&format!("{path}/pulls/{iid}/reviews"), &[], 1000)?;
    let mut latest: Vec<(GhUser, String)> = Vec::new();
    for review in reviews {
        let Some(user) = review.user else { continue };
        // Comments do not change a decision.
        if review.state == "COMMENTED" || review.state == "PENDING" {
            continue;
        }
        latest.retain(|(u, _)| u.login != user.login);
        latest.push((user, review.state));
    }
    let approved_by: Vec<User> =
        latest.iter().filter(|(_, state)| state == "APPROVED").map(|(user, _)| user.clone().into()).collect();
    let user_has_approved = approved_by.iter().any(|u| u.username == me);
    Ok(Approvals {
        approved: !approved_by.is_empty(),
        approvals_required: 0,
        approvals_left: 0,
        approved_by,
        user_can_approve: Some(me != author),
        user_has_approved: Some(user_has_approved),
    })
}

/// Its commits, oldest first as GitHub lists them (GL-MR-5).
pub fn commits(client: &GithubClient, project: &str, iid: u64) -> Result<Vec<MrCommit>, ProviderError> {
    #[derive(Deserialize)]
    struct Signature {
        #[serde(default)]
        name: String,
        #[serde(default)]
        email: String,
        #[serde(default)]
        date: Option<String>,
    }
    #[derive(Deserialize)]
    struct Inner {
        message: String,
        author: Option<Signature>,
    }
    #[derive(Deserialize)]
    struct Commit {
        sha: String,
        commit: Inner,
    }
    let found: Vec<Commit> = client.all(&format!("{}/pulls/{iid}/commits", repo_path(project)?), &[], MAX_COMMITS)?;
    let mut commits: Vec<MrCommit> = found
        .into_iter()
        .map(|c| {
            let author = c.commit.author.unwrap_or(Signature { name: String::new(), email: String::new(), date: None });
            MrCommit {
                short_id: c.sha.chars().take(8).collect(),
                title: c.commit.message.lines().next().unwrap_or_default().to_owned(),
                id: c.sha,
                author_name: author.name,
                author_email: author.email,
                authored_date: author.date,
            }
        })
        .collect();
    // Newest first, as GitLab lists them.
    commits.reverse();
    Ok(commits)
}

/// Its changed files (GL-MR-5).
pub fn files(client: &GithubClient, project: &str, iid: u64) -> Result<Vec<MrFile>, ProviderError> {
    #[derive(Deserialize)]
    struct File {
        filename: String,
        status: String,
        #[serde(default)]
        previous_filename: Option<String>,
    }
    let found: Vec<File> = client.all(&format!("{}/pulls/{iid}/files", repo_path(project)?), &[], MAX_FILES)?;
    Ok(found
        .into_iter()
        .map(|f| MrFile {
            old_path: f.previous_filename.unwrap_or_else(|| f.filename.clone()),
            new_file: f.status == "added",
            renamed_file: f.status == "renamed",
            deleted_file: f.status == "removed",
            new_path: f.filename,
        })
        .collect())
}

/// The repository's labels, by name (GL-MR-3).
pub fn labels(client: &GithubClient, project: &str) -> Result<Vec<ProjectLabel>, ProviderError> {
    let found: Vec<GhLabel> = client.all(&format!("{}/labels", repo_path(project)?), &[], MAX_FILES)?;
    let mut all: Vec<ProjectLabel> = found.into_iter().map(Into::into).collect();
    all.sort_by_key(|label| label.name.to_lowercase());
    Ok(all)
}

/// People who can be assigned or asked for a review, matching `search`.
pub fn users(client: &GithubClient, project: &str, search: &str) -> Result<Vec<User>, ProviderError> {
    let found: Vec<GhUser> = client.all(&format!("{}/assignees", repo_path(project)?), &[], 500)?;
    let needle = search.trim().to_lowercase();
    Ok(found
        .into_iter()
        .filter(|u| needle.is_empty() || u.login.to_lowercase().contains(&needle))
        .map(Into::into)
        .collect())
}

/// Sets assignees and labels (an issue's fields on GitHub), replacing them.
fn set_issue_fields(client: &GithubClient, path: &str, iid: u64, fields: &MrFields) -> Result<(), ProviderError> {
    let mut body = serde_json::Map::new();
    if let Some(assignees) = &fields.assignee_ids {
        body.insert("assignees".into(), serde_json::json!(assignees));
    }
    if let Some(labels) = &fields.labels {
        body.insert("labels".into(), serde_json::json!(labels));
    }
    if !body.is_empty() {
        let _: serde_json::Value = client.send("PATCH", &format!("{path}/issues/{iid}"), &body)?;
    }
    Ok(())
}

/// Asks exactly these people for a review: new ones are asked, others are
/// no longer.
fn set_reviewers(
    client: &GithubClient,
    path: &str,
    iid: u64,
    now: &[String],
    wanted: &[String],
) -> Result<(), ProviderError> {
    let added: Vec<&String> = wanted.iter().filter(|w| !now.contains(w)).collect();
    let removed: Vec<&String> = now.iter().filter(|n| !wanted.contains(n)).collect();
    let url = format!("{path}/pulls/{iid}/requested_reviewers");
    if !added.is_empty() {
        let _: serde_json::Value = client.send("POST", &url, &serde_json::json!({ "reviewers": added }))?;
    }
    if !removed.is_empty() {
        let _: serde_json::Value = client.send("DELETE", &url, &serde_json::json!({ "reviewers": removed }))?;
    }
    Ok(())
}

/// Opens a pull request (GL-MR-2, 3), a draft if asked.
pub fn create(client: &GithubClient, project: &str, fields: &MrFields) -> Result<MergeRequest, ProviderError> {
    fields.check(true)?;
    let path = repo_path(project)?;
    let body = serde_json::json!({
        "title": fields.title,
        "head": fields.source_branch,
        "base": fields.target_branch,
        "body": fields.description.clone().unwrap_or_default(),
        "draft": fields.draft.unwrap_or(false),
    });
    let pull: Pull = client.send("POST", &format!("{path}/pulls"), &body)?;
    set_issue_fields(client, &path, pull.number, fields)?;
    if let Some(reviewers) = fields.reviewer_ids.as_deref().filter(|r| !r.is_empty()) {
        set_reviewers(client, &path, pull.number, &[], reviewers)?;
    }
    let pull: Pull = client.get(&format!("{path}/pulls/{}", pull.number), &[])?;
    Ok(pull.summary(project))
}

/// Changes a pull request (GL-MR-2, 3).
pub fn update(
    client: &GithubClient,
    project: &str,
    iid: u64,
    fields: &MrFields,
) -> Result<MergeRequest, ProviderError> {
    fields.check(false)?;
    let path = repo_path(project)?;
    let mut body = serde_json::Map::new();
    if let Some(title) = &fields.title {
        body.insert("title".into(), title.clone().into());
    }
    if let Some(description) = &fields.description {
        body.insert("body".into(), description.clone().into());
    }
    if let Some(target) = &fields.target_branch {
        body.insert("base".into(), target.clone().into());
    }
    let mut pull: Pull = if body.is_empty() {
        client.get(&format!("{path}/pulls/{iid}"), &[])?
    } else {
        client.send("PATCH", &format!("{path}/pulls/{iid}"), &body)?
    };
    set_issue_fields(client, &path, iid, fields)?;
    if let Some(wanted) = &fields.reviewer_ids {
        let now: Vec<String> = pull.requested_reviewers.iter().map(|r| r.login.clone()).collect();
        set_reviewers(client, &path, iid, &now, wanted)?;
    }
    if fields.assignee_ids.is_some() || fields.labels.is_some() || fields.reviewer_ids.is_some() {
        pull = client.get(&format!("{path}/pulls/{iid}"), &[])?;
    }
    Ok(pull.summary(project))
}

/// Closes or reopens a pull request (GL-MR-8).
pub fn set_open(client: &GithubClient, project: &str, iid: u64, open: bool) -> Result<MergeRequest, ProviderError> {
    let body = serde_json::json!({ "state": if open { "open" } else { "closed" } });
    let pull: Pull = client.send("PATCH", &format!("{}/pulls/{iid}", repo_path(project)?), &body)?;
    Ok(pull.summary(project))
}

/// Approves a pull request with a review (GL-MR-6). GitHub has no way for a
/// reviewer to take an approval back.
pub fn approve(client: &GithubClient, project: &str, iid: u64, approve: bool) -> Result<(), ProviderError> {
    if !approve {
        return Err(ProviderError::Unsupported);
    }
    let body = serde_json::json!({ "event": "APPROVE" });
    let _: serde_json::Value = client.send("POST", &format!("{}/pulls/{iid}/reviews", repo_path(project)?), &body)?;
    Ok(())
}

/// Merges a pull request with the chosen method; deletes its branch after,
/// when asked and the branch is in the same repository (GL-MR-7).
pub fn merge(
    client: &GithubClient,
    project: &str,
    iid: u64,
    options: &MergeOptions,
) -> Result<MergeRequest, ProviderError> {
    options.check()?;
    let path = repo_path(project)?;
    let method = match options.method {
        Some(MergeMethod::Squash) => "squash",
        Some(MergeMethod::Rebase) => "rebase",
        Some(MergeMethod::Merge) => "merge",
        None if options.squash => "squash",
        None => "merge",
    };
    let mut body = serde_json::json!({ "merge_method": method });
    if let Some(sha) = &options.sha {
        body["sha"] = sha.clone().into();
    }
    let _: serde_json::Value = client.send("PUT", &format!("{path}/pulls/{iid}/merge"), &body)?;
    let pull: Pull = client.get(&format!("{path}/pulls/{iid}"), &[])?;
    let same_repo = pull.head.repo.as_ref().is_some_and(|r| r.full_name.eq_ignore_ascii_case(project));
    if options.should_remove_source_branch && same_repo {
        let branch = crate::providers::http::encode_path(&pull.head.name).replace("%2F", "/");
        // The merge is done; a branch that cannot be deleted is left.
        let _ = client.send::<_, serde_json::Value>(
            "DELETE",
            &format!("{path}/git/refs/heads/{branch}"),
            &serde_json::json!({}),
        );
    }
    Ok(pull.summary(project))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pull(json: &str) -> Pull {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn pulls_on_the_shared_model() {
        let open = pull(
            r#"{"id":1,"number":7,"title":"Fix","state":"open","draft":true,"user":{"login":"ann"},
                "head":{"ref":"fix","sha":"bbb","repo":{"full_name":"octo/x"}},"base":{"ref":"main","sha":"aaa","repo":{"full_name":"octo/x"}},
                "html_url":"https://github.com/octo/x/pull/7","labels":[{"name":"bug"}],"requested_reviewers":[{"login":"bob"}],
                "mergeable":false,"mergeable_state":"dirty"}"#,
        );
        let mr = open.summary("octo/x");
        assert_eq!((mr.iid, mr.state.as_str(), mr.source_branch.as_str()), (7, "opened", "fix"));
        assert!(mr.draft && mr.has_conflicts);
        assert_eq!(mr.detailed_merge_status.as_deref(), Some("conflict"));
        assert_eq!(mr.reviewers[0].id, "bob");
        let merged = pull(
            r#"{"id":2,"number":8,"title":"Done","state":"closed","user":{"login":"ann"},"merged_at":"2026-12-01T00:00:00Z",
                "head":{"ref":"f","sha":"c"},"base":{"ref":"main","sha":"a"},"html_url":"u","mergeable_state":"blocked"}"#,
        );
        assert_eq!(merged.summary("octo/x").state, "merged");
        assert_eq!(merged.summary("octo/x").detailed_merge_status, None);
    }
}
