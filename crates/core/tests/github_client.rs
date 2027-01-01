//! The GitHub client against a stand-in GitHub Enterprise Server on
//! localhost (`<server>/api/v3`): the token in the `Authorization` header
//! only, GitHub's answers mapped into the shared model, pagination by `Link`.

mod common;

use common::stand_in::{Answer, server, server_with_bodies};
use gitmamoru_core::providers::ProviderKind;
use gitmamoru_core::providers::accounts::{self, AccountStatus, Credentials};
use gitmamoru_core::providers::error::ProviderError;
use gitmamoru_core::providers::hosting::Hosting;
use gitmamoru_core::providers::model::{
    CiAction, IssueScope, IssueState, MergeMethod, MergeOptions, MrFields, MrScope, MrState, NewRelease,
};
use gitmamoru_core::security::secrets::Token;

fn hosting(address: &str) -> Hosting {
    Hosting::connect(ProviderKind::Github, address, None, Token::new("ghp_good".into())).unwrap()
}

const REPO: &str = r#"{"name":"shop","full_name":"octo/shop","owner":{"login":"octo","type":"Organization"},
    "html_url":"https://ghe/octo/shop","clone_url":"https://ghe/octo/shop.git","default_branch":"main","private":true,
    "description":"The shop","has_issues":true,"permissions":{"admin":false,"maintain":false,"push":true}}"#;

fn user_api(path: &str, token: &str) -> Answer {
    if token != "ghp_good" {
        return (401, r#"{"message":"Bad credentials"}"#.into(), vec![]);
    }
    if path == "/api/v3/user" {
        return (
            200,
            r#"{"login":"ann","name":"Ann Smith","avatar_url":"https://a/ann.png","html_url":"https://ghe/ann"}"#
                .into(),
            vec![
                ("x-oauth-scopes", "repo, read:org".into()),
                ("github-authentication-token-expiration", "2027-01-31 00:00:00 UTC".into()),
            ],
        );
    }
    if path.starts_with("/api/v3/user/repos?") && path.contains("page=1&") {
        return (200, format!("[{REPO}]"), vec![("link", "<https://x?page=2>; rel=\"next\"".into())]);
    }
    if path.starts_with("/api/v3/user/repos?") {
        let other = REPO.replace("octo/shop", "octo/blog").replace("\"shop\"", "\"blog\"").replace("The shop", "Notes");
        return (200, format!("[{other}]"), vec![]);
    }
    if path.starts_with("/api/v3/user/orgs") {
        return (200, r#"[{"login":"octo","description":"Octo Inc."}]"#.into(), vec![]);
    }
    if path.starts_with("/api/v3/busy") || path.starts_with("/api/v3/repos/octo/busy") {
        return (403, r#"{"message":"API rate limit exceeded"}"#.into(), vec![("x-ratelimit-remaining", "0".into())]);
    }
    (404, r#"{"message":"Not Found"}"#.into(), vec![])
}

#[test]
fn accounts_scopes_and_projects() {
    let (address, seen) = server(user_api);
    let credentials = Credentials {
        provider: ProviderKind::Github,
        instance_url: &address,
        login: None,
        token: Token::new("ghp_good".into()),
    };
    let (instance, user) = accounts::verify(&credentials).unwrap();
    assert_eq!(instance, address);
    assert_eq!((user.id.as_str(), user.name.as_str()), ("ann", "Ann Smith"));
    assert!(seen.lock().unwrap().iter().all(|p| p.starts_with("/api/v3/") && !p.contains("ghp_")));

    match hosting(&address).status().unwrap() {
        AccountStatus::Connected { token, missing, .. } => {
            let token = token.unwrap();
            assert_eq!(token.expires_at.as_deref(), Some("2027-01-31"));
            assert_eq!(token.scopes, ["repo", "read:org"]);
            assert_eq!(missing, ["workflow"]);
        }
        other => panic!("{other:?}"),
    }
    let bad = Hosting::connect(ProviderKind::Github, &address, None, Token::new("nope".into())).unwrap();
    assert_eq!(bad.status().unwrap(), AccountStatus::TokenRefused);

    let page = hosting(&address).projects("", 1).unwrap();
    assert_eq!(page.items[0].id, "octo/shop");
    assert_eq!(page.next, Some(2));
    // A search reads the user's repositories and filters them.
    let found = hosting(&address).projects("notes", 1).unwrap();
    assert_eq!(found.items.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["octo/blog"]);
    let orgs = hosting(&address).groups(None, 1).unwrap();
    assert_eq!(orgs.items[0].full_path, "octo");
    assert!(hosting(&address).groups(Some("octo"), 1).unwrap().items.is_empty(), "no nested organisations");
    // An exhausted quota is a rate limit, not a refusal (GL-API-3).
    assert!(matches!(hosting(&address).find_project("octo/busy"), Err(ProviderError::RateLimited(_))));
}

fn pulls_api(path: &str, _token: &str) -> Answer {
    let pull = |number: u64, state: &str, merged: bool, author: &str| {
        format!(
            r#"{{"id":{number}00,"number":{number},"title":"Change {number}","state":"{state}","user":{{"login":"{author}"}},
                "head":{{"ref":"topic-{number}","sha":"bbb","repo":{{"full_name":"octo/shop"}}}},
                "base":{{"ref":"main","sha":"aaa","repo":{{"full_name":"octo/shop"}}}},
                "html_url":"https://ghe/octo/shop/pull/{number}","merged_at":{merged},
                "requested_reviewers":[{{"login":"ann"}}],"assignees":[],"labels":[{{"name":"bug"}}],
                "body":"Why","mergeable":true,"mergeable_state":"blocked","changed_files":2,"comments":1,"review_comments":2}}"#,
            merged = if merged { "\"2026-12-01T00:00:00Z\"" } else { "null" },
        )
    };
    if path.starts_with("/api/v3/repos/octo/shop/pulls?") {
        return (200, format!("[{},{}]", pull(1, "closed", true, "bob"), pull(2, "closed", false, "ann")), vec![]);
    }
    if path == "/api/v3/repos/octo/shop/pulls/7" {
        return (200, pull(7, "open", false, "bob"), vec![]);
    }
    if path.starts_with("/api/v3/repos/octo/shop/compare/aaa...bbb") {
        return (200, r#"{"merge_base_commit":{"sha":"mmm"}}"#.into(), vec![]);
    }
    if path == "/api/v3/repos/octo/shop" {
        return (200, REPO.into(), vec![]);
    }
    if path.starts_with("/api/v3/repos/octo/shop/actions/runs?") {
        assert!(path.contains("head_sha=bbb"), "{path}");
        return (
            200,
            r#"{"total_count":1,"workflow_runs":[{"id":40,"status":"in_progress","head_sha":"bbb","html_url":"https://ghe/r/40"}]}"#
                .into(),
            vec![],
        );
    }
    if path.starts_with("/api/v3/repos/octo/shop/pulls/7/reviews") {
        return (
            200,
            r#"[{"user":{"login":"carl"},"state":"APPROVED"},{"user":{"login":"dan"},"state":"APPROVED"},
                {"user":{"login":"dan"},"state":"CHANGES_REQUESTED"},{"user":{"login":"carl"},"state":"COMMENTED"}]"#
                .into(),
            vec![],
        );
    }
    if path.starts_with("/api/v3/repos/octo/shop/pulls/7/files") {
        return (
            200,
            r#"[{"filename":"a.php","status":"modified"},{"filename":"c.php","status":"renamed","previous_filename":"b.php"},
                {"filename":"d.php","status":"added"}]"#
                .into(),
            vec![],
        );
    }
    if path.starts_with("/api/v3/repos/octo/shop/pulls/7/commits") {
        return (
            200,
            r#"[{"sha":"c1aaaaaaaaaa","commit":{"message":"First\n\nbody","author":{"name":"Bob","email":"b@x","date":"2026-12-01T00:00:00Z"}}},
                {"sha":"c2bbbbbbbbbb","commit":{"message":"Second","author":{"name":"Bob","email":"b@x"}}}]"#
                .into(),
            vec![],
        );
    }
    (404, r#"{"message":"Not Found"}"#.into(), vec![])
}

#[test]
fn pull_requests_list_and_view() {
    let (address, _) = server(pulls_api);
    let github = hosting(&address);
    // Merged ones: closed ones with a merge date.
    let merged = github.merge_requests("octo/shop", MrState::Merged, MrScope::All, "", "ann", 1).unwrap();
    assert_eq!(merged.items.iter().map(|m| m.iid).collect::<Vec<_>>(), [1]);
    assert_eq!(merged.items[0].state, "merged");
    let mine = github.merge_requests("octo/shop", MrState::Closed, MrScope::CreatedByMe, "", "ann", 1).unwrap();
    assert_eq!(mine.items.iter().map(|m| m.iid).collect::<Vec<_>>(), [2]);
    let review =
        github.merge_requests("octo/shop", MrState::All, MrScope::ReviewRequested, "change 1", "ann", 1).unwrap();
    assert_eq!(review.items.iter().map(|m| m.iid).collect::<Vec<_>>(), [1], "asked of ann, and matching");

    let view = github.merge_request("octo/shop", 7, "ann").unwrap();
    let details = view.details;
    assert_eq!(details.summary.state, "opened");
    assert_eq!(details.summary.detailed_merge_status.as_deref(), Some("protected"));
    assert_eq!(details.diff_refs.unwrap().base_sha, "mmm", "the merge base, not the target's tip");
    assert_eq!(details.head_pipeline.unwrap().status, "running");
    assert!(details.user.unwrap().can_merge);
    assert_eq!(details.summary.user_notes_count, 3);
    let approvals = view.approvals.unwrap();
    assert_eq!(approvals.approved_by.iter().map(|u| u.username.as_str()).collect::<Vec<_>>(), ["carl"]);
    assert_eq!(approvals.user_can_approve, Some(true));
    let files = github.mr_files("octo/shop", 7).unwrap();
    assert!(files[1].renamed_file && files[1].old_path == "b.php" && files[2].new_file);
    let commits = github.mr_commits("octo/shop", 7).unwrap();
    assert_eq!((commits[0].title.as_str(), commits[1].title.as_str()), ("Second", "First"), "newest first");
    assert_eq!(commits[1].short_id, "c1aaaaaa");
    assert!(github.mr_head_files("octo/shop", 7, "bbb").unwrap().is_none());
}

fn pull_write_api(path: &str, _token: &str) -> Answer {
    let pull = r#"{"id":900,"number":9,"title":"New","state":"open","user":{"login":"ann"},
        "head":{"ref":"topic","sha":"bbb","repo":{"full_name":"octo/shop"}},"base":{"ref":"main","sha":"aaa","repo":{"full_name":"octo/shop"}},
        "html_url":"https://ghe/octo/shop/pull/9","requested_reviewers":[{"login":"bob"}]}"#;
    if path == "/api/v3/repos/octo/shop/pulls" {
        return (201, pull.into(), vec![]);
    }
    if path.ends_with("/merge") {
        return (200, r#"{"sha":"ccc","merged":true,"message":"Pull Request successfully merged"}"#.into(), vec![]);
    }
    if path.ends_with("/reviews") {
        return (200, r#"{"id":1,"state":"APPROVED"}"#.into(), vec![]);
    }
    if path.starts_with("/api/v3/repos/octo/shop/git/refs/heads/") {
        return (204, String::new(), vec![]);
    }
    if path.starts_with("/api/v3/repos/octo/shop/pulls/9") || path.starts_with("/api/v3/repos/octo/shop/issues/9") {
        return (200, pull.into(), vec![]);
    }
    (404, r#"{"message":"Not Found"}"#.into(), vec![])
}

#[test]
fn pull_requests_are_created_changed_approved_and_merged() {
    let (address, _, requests) = server_with_bodies(pull_write_api);
    let github = hosting(&address);
    let fields = MrFields {
        source_branch: Some("topic".into()),
        target_branch: Some("main".into()),
        title: Some("New".into()),
        description: None,
        assignee_ids: Some(vec!["ann".into()]),
        reviewer_ids: Some(vec!["bob".into()]),
        labels: Some(vec!["bug".into()]),
        remove_source_branch: None,
        squash: None,
        draft: Some(true),
    };
    assert_eq!(github.mr_create("octo/shop", &fields).unwrap().iid, 9);
    let edit = MrFields { reviewer_ids: Some(vec!["carl".into()]), ..MrFields::default() };
    github.mr_update("octo/shop", 9, &edit).unwrap();
    github.mr_approve("octo/shop", 9, true).unwrap();
    assert!(matches!(github.mr_approve("octo/shop", 9, false), Err(ProviderError::Unsupported)));
    let options = MergeOptions {
        squash: false,
        should_remove_source_branch: true,
        sha: Some("b".repeat(40)),
        method: Some(MergeMethod::Rebase),
    };
    github.mr_merge("octo/shop", 9, &options).unwrap();

    let requests = requests.lock().unwrap();
    let writes: Vec<(String, String, serde_json::Value)> = requests
        .iter()
        .filter(|(m, _, _)| m != "GET")
        .map(|(m, p, b)| (m.clone(), p.clone(), serde_json::from_str(b).unwrap_or(serde_json::Value::Null)))
        .collect();
    let find = |method: &str, path: &str| {
        writes
            .iter()
            .find(|(m, p, _)| m == method && p == path)
            .unwrap_or_else(|| panic!("{method} {path}: {writes:?}"))
    };
    let created = &find("POST", "/api/v3/repos/octo/shop/pulls").2;
    assert_eq!((created["head"].as_str(), created["draft"].as_bool()), (Some("topic"), Some(true)));
    let fields = &find("PATCH", "/api/v3/repos/octo/shop/issues/9").2;
    assert_eq!(fields, &serde_json::json!({"assignees": ["ann"], "labels": ["bug"]}));
    // The edit asks carl and no longer bob.
    let asked: Vec<&serde_json::Value> = writes
        .iter()
        .filter(|(_, p, _)| p == "/api/v3/repos/octo/shop/pulls/9/requested_reviewers")
        .map(|(_, _, b)| b)
        .collect();
    assert!(asked.contains(&&serde_json::json!({"reviewers": ["carl"]})), "{asked:?}");
    assert!(writes.iter().any(|(m, p, b)| m == "DELETE"
        && p == "/api/v3/repos/octo/shop/pulls/9/requested_reviewers"
        && b == &serde_json::json!({"reviewers": ["bob"]})));
    assert_eq!(find("POST", "/api/v3/repos/octo/shop/pulls/9/reviews").2, serde_json::json!({"event": "APPROVE"}));
    assert_eq!(
        find("PUT", "/api/v3/repos/octo/shop/pulls/9/merge").2,
        serde_json::json!({"merge_method": "rebase", "sha": "b".repeat(40)})
    );
    find("DELETE", "/api/v3/repos/octo/shop/git/refs/heads/topic");
}

fn issues_api(path: &str, _token: &str) -> Answer {
    let issue = r#"{"id":300,"number":12,"title":"Tax rounding","state":"open","user":{"login":"ann"},
        "html_url":"https://ghe/octo/shop/issues/12","labels":[{"name":"bug"}],"comments":2}"#;
    let pull_as_issue = r#"{"id":301,"number":13,"title":"A pull request","state":"open","user":{"login":"ann"},
        "html_url":"https://ghe/octo/shop/pull/13","pull_request":{"url":"x"}}"#;
    if path.starts_with("/api/v3/repos/octo/shop/issues?") {
        assert!(path.contains("assignee=ann"), "{path}");
        return (200, format!("[{issue},{pull_as_issue}]"), vec![]);
    }
    if path.starts_with("/api/v3/search/issues?") {
        assert!(path.contains("repo%3Aocto%2Fshop") && path.contains("is%3Aissue"), "{path}");
        return (200, format!(r#"{{"total_count":120,"items":[{issue}]}}"#), vec![]);
    }
    if path.starts_with("/api/v3/repos/octo/shop/issues/12/comments") {
        return (200, r#"[{"id":5,"body":"Seen","user":{"login":"bob"}}]"#.into(), vec![]);
    }
    (404, r#"{"message":"Not Found"}"#.into(), vec![])
}

#[test]
fn issues_without_pull_requests() {
    let (address, _) = server(issues_api);
    let github = hosting(&address);
    let found = github.issues("octo/shop", IssueState::Opened, IssueScope::AssignedToMe, "", "ann", 1).unwrap();
    assert_eq!(found.items.iter().map(|i| i.iid).collect::<Vec<_>>(), [12], "pull requests are left out");
    assert_eq!(found.items[0].state, "opened");
    let searched = github.issues("octo/shop", IssueState::All, IssueScope::All, "tax", "ann", 1).unwrap();
    assert_eq!((searched.total, searched.next), (Some(120), Some(2)));
    let notes = github.issue_notes("octo/shop", 12).unwrap();
    assert_eq!(notes[0].author.username, "bob");
}

/// The same stand-in under another host name: not the server of the token.
static STORAGE: std::sync::OnceLock<String> = std::sync::OnceLock::new();

fn actions_api(path: &str, token: &str) -> Answer {
    let run = r#"{"id":40,"name":"CI","status":"completed","conclusion":"success","head_branch":"main","head_sha":"abc",
        "event":"push","html_url":"https://ghe/octo/shop/actions/runs/40"}"#;
    if path.starts_with("/api/v3/repos/octo/shop/actions/runs?") {
        return (200, format!(r#"{{"total_count":75,"workflow_runs":[{run}]}}"#), vec![]);
    }
    if path.starts_with("/api/v3/repos/octo/shop/actions/runs/40/jobs") {
        return (
            200,
            r#"{"total_count":1,"jobs":[{"id":2,"name":"test","status":"completed","conclusion":"failure","html_url":"https://ghe/j/2"}]}"#
                .into(),
            vec![],
        );
    }
    if path == "/api/v3/repos/octo/shop/actions/runs/40" {
        return (200, run.into(), vec![]);
    }
    if path == "/api/v3/repos/octo/shop/actions/jobs/2/logs" {
        let storage = STORAGE.get().unwrap();
        return (302, String::new(), vec![("location", format!("{storage}/blob/log.txt"))]);
    }
    if path == "/api/v3/repos/octo/shop/actions/jobs/3/logs" {
        return (302, String::new(), vec![("location", "/api/v3/moved".into())]);
    }
    if path == "/api/v3/moved" {
        // The same server under another path: the token is needed.
        assert_eq!(token, "ghp_good");
        return (200, "moved".into(), vec![]);
    }
    if path == "/blob/log.txt" {
        // Storage gets no token.
        assert!(token.is_empty(), "token sent to the storage address");
        return (200, "2026-12-16T10:00:00.0000000Z \u{1b}[31mFAIL\u{1b}[0m tests\n".into(), vec![]);
    }
    if path.ends_with("/rerun-failed-jobs") || path.ends_with("/cancel") {
        return (201, "{}".into(), vec![]);
    }
    (404, r#"{"message":"Not Found"}"#.into(), vec![])
}

#[test]
fn workflow_runs_jobs_logs_and_actions() {
    let (address, _, requests) = server_with_bodies(actions_api);
    STORAGE.set(address.replace("127.0.0.1", "localhost")).unwrap();
    assert_ne!(STORAGE.get(), Some(&address));
    let github = hosting(&address);
    let runs = github.pipelines("octo/shop", Some("main"), 1).unwrap();
    assert_eq!((runs.items[0].id.as_str(), runs.items[0].status.as_str()), ("40", "success"));
    assert_eq!((runs.total, runs.next), (Some(75), Some(2)));
    let view = github.pipeline("octo/shop", "40").unwrap();
    assert_eq!((view.jobs[0].stage.as_str(), view.jobs[0].status.as_str()), ("CI", "failed"));
    assert_eq!(github.job_log("octo/shop", "40", "2").unwrap(), "FAIL tests");
    assert_eq!(github.job_log("octo/shop", "40", "3").unwrap(), "moved");
    github.pipeline_action("octo/shop", "40", CiAction::Retry).unwrap();
    assert!(matches!(github.job_action("octo/shop", "2", CiAction::Cancel), Err(ProviderError::Unsupported)));
    assert!(matches!(github.pipeline("octo/shop", "not-a-number"), Err(ProviderError::InvalidInput(_))));
    let posted: Vec<String> =
        requests.lock().unwrap().iter().filter(|(m, _, _)| m == "POST").map(|(_, p, _)| p.clone()).collect();
    assert_eq!(posted, ["/api/v3/repos/octo/shop/actions/runs/40/rerun-failed-jobs"]);
}

fn releases_api(path: &str, _token: &str) -> Answer {
    let release = r#"{"tag_name":"v1.0.0","name":"1.0.0","body":"Notes","published_at":"2026-12-01T00:00:00Z",
        "prerelease":false,"author":{"login":"ann"},"html_url":"https://ghe/octo/shop/releases/tag/v1.0.0",
        "zipball_url":"https://ghe/z","tarball_url":"https://ghe/t",
        "assets":[{"name":"shop.deb","browser_download_url":"https://ghe/d/shop.deb"}]}"#;
    if path.starts_with("/api/v3/repos/octo/shop/releases?") || path == "/api/v3/repos/octo/shop/releases" {
        return (
            if path.contains('?') { 200 } else { 201 },
            if path.contains('?') { format!("[{release}]") } else { release.into() },
            vec![],
        );
    }
    if path == "/api/v3/repos/octo/shop/releases/tags/v1.0.0" {
        return (200, release.into(), vec![]);
    }
    (404, r#"{"message":"Not Found"}"#.into(), vec![])
}

#[test]
fn releases_with_assets() {
    let (address, _, requests) = server_with_bodies(releases_api);
    let github = hosting(&address);
    assert_eq!(github.releases("octo/shop", 1).unwrap().items[0].tag_name, "v1.0.0");
    let release = github.release("octo/shop", "v1.0.0").unwrap();
    assert_eq!(release.assets.links[0].url, "https://ghe/d/shop.deb");
    assert_eq!(release.assets.sources.len(), 2);
    let new = NewRelease { tag_name: "v1.1.0".into(), git_ref: Some("main".into()), name: None, description: None };
    github.release_create("octo/shop", &new).unwrap();
    let requests = requests.lock().unwrap();
    let body: serde_json::Value = serde_json::from_str(&requests.last().unwrap().2).unwrap();
    assert_eq!(body, serde_json::json!({"tag_name": "v1.1.0", "target_commitish": "main"}));
}
