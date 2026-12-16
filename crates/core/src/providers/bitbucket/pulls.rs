//! Pull requests (GL-MR-1..8, PRV-6), as merge requests of the shared model.
//! Bitbucket's pull requests have no assignees or labels, and a declined one
//! cannot be reopened.

use serde::Deserialize;

use super::client::{BitbucketClient, PER_PAGE, repo_path};
use super::types::{BbUser, Links, status_state};
use crate::providers::error::ProviderError;
use crate::providers::model::{
    Approvals, DiffRefs, MergeMethod, MergeOptions, MergeRequest, MergeRequestDetails, MergeRequestView, MrCommit,
    MrFields, MrFile, MrScope, MrState, Paged, PipelineInfo, User,
};

/// Most changed files read for one pull request.
const MAX_FILES: usize = 3000;
/// Most commits read for one pull request.
const MAX_COMMITS: usize = 1000;

#[derive(Debug, Clone, Deserialize)]
struct Commit {
    hash: String,
}

#[derive(Debug, Clone, Deserialize)]
struct Branch {
    name: String,
}

#[derive(Debug, Clone, Deserialize)]
struct RepoName {
    full_name: String,
}

#[derive(Debug, Clone, Deserialize)]
struct End {
    branch: Branch,
    #[serde(default)]
    commit: Option<Commit>,
    #[serde(default)]
    repository: Option<RepoName>,
}

#[derive(Debug, Clone, Deserialize)]
struct Participant {
    user: BbUser,
    #[serde(default)]
    approved: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct Pull {
    id: u64,
    title: String,
    state: String,
    #[serde(default)]
    draft: bool,
    author: BbUser,
    source: End,
    destination: End,
    #[serde(default)]
    links: Links,
    #[serde(default)]
    created_on: Option<String>,
    #[serde(default)]
    updated_on: Option<String>,
    #[serde(default)]
    comment_count: u32,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    reviewers: Vec<BbUser>,
    #[serde(default)]
    participants: Vec<Participant>,
    #[serde(default)]
    merge_commit: Option<Commit>,
    #[serde(default)]
    closed_by: Option<BbUser>,
    #[serde(default)]
    close_source_branch: bool,
}

impl Pull {
    fn summary(&self, project: &str) -> MergeRequest {
        let state = match self.state.as_str() {
            "OPEN" => "opened",
            "MERGED" => "merged",
            _ => "closed",
        };
        MergeRequest {
            id: self.id,
            iid: self.id,
            project_id: project.to_owned(),
            title: self.title.clone(),
            state: state.to_owned(),
            draft: self.draft,
            author: self.author.clone().into(),
            source_branch: self.source.branch.name.clone(),
            target_branch: self.destination.branch.name.clone(),
            source_project_id: self.source.repository.as_ref().map(|r| r.full_name.clone()),
            target_project_id: self.destination.repository.as_ref().map(|r| r.full_name.clone()),
            web_url: self
                .links
                .html
                .href
                .clone()
                .unwrap_or_else(|| format!("https://bitbucket.org/{project}/pull-requests/{}", self.id)),
            created_at: self.created_on.clone(),
            updated_at: self.updated_on.clone(),
            labels: Vec::new(),
            user_notes_count: self.comment_count,
            has_conflicts: false,
            detailed_merge_status: None,
            assignees: Vec::new(),
            reviewers: self.reviewers.iter().cloned().map(Into::into).collect(),
        }
    }
}

/// A text for Bitbucket's `q` parameter, without quotes that could end it.
fn quoted(text: &str) -> String {
    format!("\"{}\"", text.replace(['"', '\\'], ""))
}

/// One page of a repository's pull requests, most recently updated first
/// (GL-MR-1). `me` is the account's UUID. Bitbucket has no assignees, so
/// "assigned to me" finds nothing.
pub fn list(
    client: &BitbucketClient,
    project: &str,
    state: MrState,
    scope: MrScope,
    search: &str,
    me: &str,
    page: u32,
) -> Result<Paged<MergeRequest>, ProviderError> {
    if scope == MrScope::AssignedToMe {
        return Ok(Paged { items: Vec::new(), next: None, total: Some(0) });
    }
    let mut filters = Vec::new();
    filters.push(match state {
        MrState::Opened => "state = \"OPEN\"".to_owned(),
        MrState::Merged => "state = \"MERGED\"".to_owned(),
        MrState::Closed => "(state = \"DECLINED\" OR state = \"SUPERSEDED\")".to_owned(),
        MrState::All => {
            "(state = \"OPEN\" OR state = \"MERGED\" OR state = \"DECLINED\" OR state = \"SUPERSEDED\")".to_owned()
        }
    });
    match scope {
        MrScope::CreatedByMe => filters.push(format!("author.uuid = {}", quoted(me))),
        MrScope::ReviewRequested => filters.push(format!("reviewers.uuid = {}", quoted(me))),
        MrScope::All | MrScope::AssignedToMe => {}
    }
    let search = search.trim();
    if !search.is_empty() {
        filters.push(format!("title ~ {}", quoted(search)));
    }
    let q = filters.join(" AND ");
    let query = [("q", q.as_str()), ("sort", "-updated_on")];
    let found = client.page::<Pull>(&format!("{}/pullrequests", repo_path(project)?), &query, page, PER_PAGE)?;
    Ok(Paged {
        items: found.items.iter().map(|pull| pull.summary(project)).collect(),
        next: found.next,
        total: found.total,
    })
}

/// The newest build status of a commit (Bitbucket Pipelines and other CI).
fn head_status(client: &BitbucketClient, path: &str, sha: &str) -> Option<PipelineInfo> {
    #[derive(Deserialize)]
    struct Status {
        key: String,
        state: String,
        #[serde(default)]
        url: Option<String>,
    }
    let found =
        client.page::<Status>(&format!("{path}/commit/{sha}/statuses"), &[("sort", "-created_on")], 1, 1).ok()?;
    let status = found.items.into_iter().next()?;
    Some(PipelineInfo { id: status.key, status: status_state(&status.state), web_url: status.url })
}

/// One pull request with its approvals (GL-MR-4, GL-MR-5). `me` is the
/// account's UUID.
pub fn view(client: &BitbucketClient, project: &str, iid: u64, me: &str) -> Result<MergeRequestView, ProviderError> {
    let path = repo_path(project)?;
    let pull: Pull = client.get(&format!("{path}/pullrequests/{iid}"), &[])?;
    let head = pull.source.commit.as_ref().map(|c| c.hash.clone());
    let target = pull.destination.commit.as_ref().map(|c| c.hash.clone());
    // The commit both sides grew from: the changes are `merge base..head`.
    let base = match (&head, &target) {
        (Some(head), Some(target)) => client
            .get::<Commit>(&format!("{path}/merge-base/{target}..{head}"), &[])
            .map(|c| c.hash)
            .unwrap_or_else(|_| target.clone()),
        _ => String::new(),
    };
    let diff_refs = head.clone().filter(|_| !base.is_empty()).map(|head_sha| DiffRefs {
        base_sha: base.clone(),
        head_sha,
        start_sha: base.clone(),
    });
    let approved_by: Vec<User> =
        pull.participants.iter().filter(|p| p.approved).map(|p| p.user.clone().into()).collect();
    let author = pull.author.uuid.clone().unwrap_or_default();
    let approvals = Approvals {
        approved: !approved_by.is_empty(),
        approvals_required: 0,
        approvals_left: 0,
        user_has_approved: Some(approved_by.iter().any(|u| u.id == me)),
        user_can_approve: Some(author != me),
        approved_by,
    };
    let merged = pull.state == "MERGED";
    let details = MergeRequestDetails {
        summary: pull.summary(project),
        description: pull.description.clone().filter(|d| !d.is_empty()),
        head_pipeline: head.as_deref().and_then(|sha| head_status(client, &path, sha)),
        diff_refs,
        changes_count: None,
        merged_by: if merged { pull.closed_by.clone().map(Into::into) } else { None },
        merged_at: if merged { pull.updated_on.clone() } else { None },
        closed_at: if pull.state == "OPEN" { None } else { pull.updated_on.clone() },
        sha: head,
        merge_commit_sha: pull.merge_commit.as_ref().map(|c| c.hash.clone()),
        squash: false,
        force_remove_source_branch: Some(pull.close_source_branch),
        user: None,
    };
    Ok(MergeRequestView { details, approvals: Some(approvals) })
}

/// Its commits, newest first (GL-MR-5).
pub fn commits(client: &BitbucketClient, project: &str, iid: u64) -> Result<Vec<MrCommit>, ProviderError> {
    #[derive(Deserialize)]
    struct Author {
        #[serde(default)]
        raw: String,
    }
    #[derive(Deserialize)]
    struct BbCommit {
        hash: String,
        #[serde(default)]
        message: String,
        #[serde(default)]
        author: Option<Author>,
        #[serde(default)]
        date: Option<String>,
    }
    let found: Vec<BbCommit> =
        client.all(&format!("{}/pullrequests/{iid}/commits", repo_path(project)?), &[], MAX_COMMITS)?;
    Ok(found
        .into_iter()
        .map(|c| {
            // "Ann Smith <ann@example.org>"
            let raw = c.author.map(|a| a.raw).unwrap_or_default();
            let (name, email) = match raw.split_once('<') {
                Some((name, rest)) => (name.trim().to_owned(), rest.trim_end_matches('>').trim().to_owned()),
                None => (raw.trim().to_owned(), String::new()),
            };
            MrCommit {
                short_id: c.hash.chars().take(8).collect(),
                title: c.message.lines().next().unwrap_or_default().to_owned(),
                id: c.hash,
                author_name: name,
                author_email: email,
                authored_date: c.date,
            }
        })
        .collect())
}

/// Its changed files (GL-MR-5).
pub fn files(client: &BitbucketClient, project: &str, iid: u64) -> Result<Vec<MrFile>, ProviderError> {
    #[derive(Deserialize)]
    struct FilePath {
        path: String,
    }
    #[derive(Deserialize)]
    struct Stat {
        status: String,
        #[serde(default)]
        old: Option<FilePath>,
        #[serde(default)]
        new: Option<FilePath>,
    }
    let found: Vec<Stat> =
        client.all(&format!("{}/pullrequests/{iid}/diffstat", repo_path(project)?), &[], MAX_FILES)?;
    Ok(found
        .into_iter()
        .filter_map(|stat| {
            let old = stat.old.map(|p| p.path);
            let new = stat.new.map(|p| p.path);
            let new_path = new.clone().or(old.clone())?;
            Some(MrFile {
                old_path: old.unwrap_or_else(|| new_path.clone()),
                new_file: stat.status == "added",
                renamed_file: stat.status == "renamed",
                deleted_file: stat.status == "removed",
                new_path,
            })
        })
        .collect())
}

/// People of the workspace who can be asked for a review, matching `search`.
pub fn users(client: &BitbucketClient, project: &str, search: &str) -> Result<Vec<User>, ProviderError> {
    #[derive(Deserialize)]
    struct Membership {
        user: BbUser,
    }
    repo_path(project)?;
    let workspace = project.split('/').next().unwrap_or_default();
    let found: Vec<Membership> = match client.all(&format!("/workspaces/{workspace}/members"), &[], 500) {
        Ok(found) => found,
        // Some workspaces do not show their members to everyone.
        Err(ProviderError::Forbidden(_) | ProviderError::NotFound) => Vec::new(),
        Err(error) => return Err(error),
    };
    let needle = search.trim().to_lowercase();
    Ok(found
        .into_iter()
        .map(|m| User::from(m.user))
        .filter(|u| {
            needle.is_empty() || u.username.to_lowercase().contains(&needle) || u.name.to_lowercase().contains(&needle)
        })
        .collect())
}

fn reviewers(ids: &[String]) -> serde_json::Value {
    serde_json::Value::Array(ids.iter().map(|uuid| serde_json::json!({ "uuid": uuid })).collect())
}

/// Opens a pull request (GL-MR-2, 3), a draft if asked.
pub fn create(client: &BitbucketClient, project: &str, fields: &MrFields) -> Result<MergeRequest, ProviderError> {
    fields.check(true)?;
    let mut body = serde_json::json!({
        "title": fields.title,
        "description": fields.description.clone().unwrap_or_default(),
        "source": { "branch": { "name": fields.source_branch } },
        "destination": { "branch": { "name": fields.target_branch } },
        "close_source_branch": fields.remove_source_branch.unwrap_or(false),
        "draft": fields.draft.unwrap_or(false),
    });
    if let Some(ids) = &fields.reviewer_ids {
        body["reviewers"] = reviewers(ids);
    }
    let pull: Pull = client.send("POST", &format!("{}/pullrequests", repo_path(project)?), &body)?;
    Ok(pull.summary(project))
}

/// Changes a pull request (GL-MR-2, 3).
pub fn update(
    client: &BitbucketClient,
    project: &str,
    iid: u64,
    fields: &MrFields,
) -> Result<MergeRequest, ProviderError> {
    fields.check(false)?;
    let path = format!("{}/pullrequests/{iid}", repo_path(project)?);
    let mut body = serde_json::Map::new();
    if let Some(title) = &fields.title {
        body.insert("title".into(), title.clone().into());
    }
    if let Some(description) = &fields.description {
        body.insert("description".into(), description.clone().into());
    }
    if let Some(target) = &fields.target_branch {
        body.insert("destination".into(), serde_json::json!({ "branch": { "name": target } }));
    }
    if let Some(ids) = &fields.reviewer_ids {
        body.insert("reviewers".into(), reviewers(ids));
    }
    if let Some(close) = fields.remove_source_branch {
        body.insert("close_source_branch".into(), close.into());
    }
    let pull: Pull = client.send("PUT", &path, &body)?;
    Ok(pull.summary(project))
}

/// Declines a pull request (GL-MR-8). Bitbucket cannot reopen one.
pub fn set_open(client: &BitbucketClient, project: &str, iid: u64, open: bool) -> Result<MergeRequest, ProviderError> {
    if open {
        return Err(ProviderError::Unsupported);
    }
    let path = format!("{}/pullrequests/{iid}/decline", repo_path(project)?);
    let pull: Pull = client.send("POST", &path, &serde_json::json!({}))?;
    Ok(pull.summary(project))
}

/// Approves a pull request, or takes the approval back (GL-MR-6).
pub fn approve(client: &BitbucketClient, project: &str, iid: u64, approve: bool) -> Result<(), ProviderError> {
    let path = format!("{}/pullrequests/{iid}/approve", repo_path(project)?);
    if approve {
        let _: serde_json::Value = client.send("POST", &path, &serde_json::json!({}))?;
        Ok(())
    } else {
        client.delete(&path)
    }
}

/// Merges a pull request with the chosen strategy, closing its branch when
/// asked (GL-MR-7).
pub fn merge(
    client: &BitbucketClient,
    project: &str,
    iid: u64,
    options: &MergeOptions,
) -> Result<MergeRequest, ProviderError> {
    options.check()?;
    let path = format!("{}/pullrequests/{iid}", repo_path(project)?);
    let strategy = match options.method {
        Some(MergeMethod::Squash) => "squash",
        Some(MergeMethod::Rebase) => "fast_forward",
        Some(MergeMethod::Merge) => "merge_commit",
        None if options.squash => "squash",
        None => "merge_commit",
    };
    let body = serde_json::json!({
        "merge_strategy": strategy,
        "close_source_branch": options.should_remove_source_branch,
    });
    let _: serde_json::Value = client.send("POST", &format!("{path}/merge"), &body)?;
    let pull: Pull = client.get(&path, &[])?;
    Ok(pull.summary(project))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pulls_on_the_shared_model() {
        let pull: Pull = serde_json::from_str(
            r#"{"id":5,"title":"Tax","state":"DECLINED","author":{"uuid":"{a}","nickname":"ann","display_name":"Ann"},
                "source":{"branch":{"name":"tax"},"commit":{"hash":"abc"}},"destination":{"branch":{"name":"main"}},
                "reviewers":[{"uuid":"{b}","nickname":"bob"}],"links":{"html":{"href":"https://bitbucket.org/t/s/pull-requests/5"}}}"#,
        )
        .unwrap();
        let mr = pull.summary("t/s");
        assert_eq!((mr.iid, mr.state.as_str(), mr.source_branch.as_str()), (5, "closed", "tax"));
        assert_eq!(mr.author.id, "{a}");
        assert_eq!(mr.reviewers[0].username, "bob");
        assert!(mr.labels.is_empty() && mr.assignees.is_empty());
    }

    #[test]
    fn filters_keep_their_quotes() {
        assert_eq!(quoted("a\"b"), "\"ab\"");
    }
}
