//! The Bitbucket Cloud client against a stand-in server on localhost
//! (`<address>/2.0`): the e-mail and token in `Authorization: Basic` only,
//! Bitbucket's answers mapped into the shared model, pages by `next`.

mod common;

use base64::Engine;
use common::stand_in::{Answer, server, server_with_bodies};
use gitmamoru_core::providers::ProviderKind;
use gitmamoru_core::providers::accounts::{self, AccountStatus, Credentials};
use gitmamoru_core::providers::error::ProviderError;
use gitmamoru_core::providers::hosting::Hosting;
use gitmamoru_core::providers::model::{
    CiAction, IssueScope, IssueState, MergeMethod, MergeOptions, MrFields, MrScope, MrState,
};
use gitmamoru_core::security::secrets::Token;

const ME: &str = "{11111111-aaaa}";

fn basic(login: &str, token: &str) -> String {
    format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(format!("{login}:{token}")))
}

fn hosting(address: &str) -> Hosting {
    Hosting::connect(ProviderKind::Bitbucket, address, Some("ann@example.org"), Token::new("ATATT_good".into()))
        .unwrap()
}

fn repo(full: &str, updated: &str) -> String {
    let name = full.split('/').nth(1).unwrap();
    format!(
        r#"{{"full_name":"{full}","name":"{name}","is_private":true,"updated_on":"{updated}","has_issues":false,
            "mainbranch":{{"name":"main"}},"links":{{"html":{{"href":"https://bitbucket.org/{full}"}},
            "clone":[{{"name":"https","href":"https://ann@bitbucket.org/{full}.git"}}]}}}}"#
    )
}

fn api(path: &str, token: &str) -> Answer {
    if token != basic("ann@example.org", "ATATT_good") {
        return (401, r#"{"type":"error","error":{"message":"Unauthorized"}}"#.into(), vec![]);
    }
    if path == "/2.0/user" {
        return (
            200,
            format!(
                r#"{{"uuid":"{ME}","nickname":"ann","display_name":"Ann Smith","links":{{"avatar":{{"href":"https://a/ann.png"}}}}}}"#
            ),
            vec![],
        );
    }
    if path.starts_with("/2.0/user/workspaces") {
        return (
            200,
            r#"{"values":[{"workspace":{"slug":"team","name":"The Team"}},{"workspace":{"slug":"ann","name":"Ann"}}]}"#
                .into(),
            vec![],
        );
    }
    if path.starts_with("/2.0/repositories/team?") {
        assert!(path.contains("role=member"), "{path}");
        return (200, format!(r#"{{"values":[{}],"size":1}}"#, repo("team/shop", "2026-12-01")), vec![]);
    }
    if path.starts_with("/2.0/repositories/ann?") {
        return (200, format!(r#"{{"values":[{}],"next":"x"}}"#, repo("ann/notes", "2026-12-10")), vec![]);
    }
    (404, r#"{"type":"error","error":{"message":"Repository not found"}}"#.into(), vec![])
}

#[test]
fn accounts_and_repositories() {
    let (address, seen) = server(api);
    let credentials = Credentials {
        provider: ProviderKind::Bitbucket,
        instance_url: &address,
        login: Some("ann@example.org"),
        token: Token::new("ATATT_good".into()),
    };
    let (_, user) = accounts::verify(&credentials).unwrap();
    assert_eq!((user.id.as_str(), user.username.as_str(), user.name.as_str()), (ME, "ann", "Ann Smith"));
    let no_login = Credentials { login: None, ..credentials };
    assert!(matches!(
        accounts::verify(&no_login),
        Err(accounts::AccountError::Provider(ProviderError::InvalidInput(_)))
    ));
    assert!(seen.lock().unwrap().iter().all(|p| !p.contains("ATATT")));

    assert!(matches!(hosting(&address).status().unwrap(), AccountStatus::Connected { token: None, .. }));
    let refused =
        Hosting::connect(ProviderKind::Bitbucket, &address, Some("ann@example.org"), Token::new("bad".into())).unwrap();
    assert_eq!(refused.status().unwrap(), AccountStatus::TokenRefused);

    // Every workspace's repositories, most recently changed first.
    let mine = hosting(&address).projects("", 1).unwrap();
    assert_eq!(mine.items.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["ann/notes", "team/shop"]);
    assert_eq!(mine.items[1].http_url_to_repo.as_deref(), Some("https://bitbucket.org/team/shop.git"));
    assert_eq!(mine.items[1].issues_enabled, Some(false));
    let workspaces = hosting(&address).groups(None, 1).unwrap();
    assert_eq!(workspaces.items.iter().map(|g| g.full_path.as_str()).collect::<Vec<_>>(), ["team", "ann"]);
    let team = hosting(&address).group_projects("ann", 1).unwrap();
    assert_eq!(team.next, Some(2));
    // Releases do not exist on Bitbucket.
    assert!(matches!(hosting(&address).releases("team/shop", 1), Err(ProviderError::Unsupported)));
}

fn pulls_api(path: &str, _token: &str) -> Answer {
    let pull = format!(
        r#"{{"id":5,"title":"Tax rounding","state":"OPEN","author":{{"uuid":"{{bob}}","nickname":"bob"}},
            "source":{{"branch":{{"name":"tax"}},"commit":{{"hash":"abc123abc123"}},"repository":{{"full_name":"team/shop"}}}},
            "destination":{{"branch":{{"name":"main"}},"commit":{{"hash":"def456def456"}}}},
            "reviewers":[{{"uuid":"{ME}","nickname":"ann"}}],
            "participants":[{{"user":{{"uuid":"{{carl}}","nickname":"carl"}},"approved":true}},{{"user":{{"uuid":"{ME}","nickname":"ann"}},"approved":false}}],
            "comment_count":3,"close_source_branch":true,"description":"Rounds half up."}}"#
    );
    if path.starts_with("/2.0/repositories/team/shop/pullrequests?") {
        return (200, format!(r#"{{"values":[{pull}],"size":1}}"#), vec![]);
    }
    if path.starts_with("/2.0/repositories/team/shop/merge-base/def456def456..abc123abc123") {
        return (200, r#"{"hash":"0123456789abcdef0123456789abcdef01234567"}"#.into(), vec![]);
    }
    if path.starts_with("/2.0/repositories/team/shop/commit/abc123abc123/statuses") {
        return (
            200,
            r#"{"values":[{"key":"pipeline-7","state":"INPROGRESS","url":"https://bb/p/7"}]}"#.into(),
            vec![],
        );
    }
    if path.starts_with("/2.0/repositories/team/shop/pullrequests/5/diffstat") {
        return (
            200,
            r#"{"values":[{"status":"modified","old":{"path":"a.php"},"new":{"path":"a.php"}},
                {"status":"removed","old":{"path":"b.php"},"new":null},
                {"status":"renamed","old":{"path":"c.php"},"new":{"path":"d.php"}}]}"#
                .into(),
            vec![],
        );
    }
    if path.starts_with("/2.0/repositories/team/shop/pullrequests/5/commits") {
        return (
            200,
            r#"{"values":[{"hash":"abc123abc123ffff","message":"Round half up\n\nWhy","author":{"raw":"Bob Brown <bob@example.org>"}}]}"#
                .into(),
            vec![],
        );
    }
    if path.starts_with("/2.0/repositories/team/shop/pullrequests/5/merge") {
        return (200, "{}".into(), vec![]);
    }
    if path.ends_with("/approve") || path.ends_with("/decline") {
        return (200, if path.ends_with("/decline") { pull.replace("OPEN", "DECLINED") } else { "{}".into() }, vec![]);
    }
    if path == "/2.0/repositories/team/shop/pullrequests"
        || path.starts_with("/2.0/repositories/team/shop/pullrequests/5")
    {
        return (if path.ends_with("pullrequests") { 201 } else { 200 }, pull, vec![]);
    }
    (404, r#"{"type":"error","error":{"message":"Not found"}}"#.into(), vec![])
}

#[test]
fn pull_requests() {
    let (address, _, requests) = server_with_bodies(pulls_api);
    let bitbucket = hosting(&address);
    let page = bitbucket.merge_requests("team/shop", MrState::Opened, MrScope::ReviewRequested, "tax", ME, 1).unwrap();
    assert_eq!((page.items[0].iid, page.items[0].state.as_str()), (5, "opened"));
    assert!(page.items[0].labels.is_empty() && page.items[0].assignees.is_empty());
    let none = bitbucket.merge_requests("team/shop", MrState::Opened, MrScope::AssignedToMe, "", ME, 1).unwrap();
    assert!(none.items.is_empty(), "no assignees on Bitbucket");

    let view = bitbucket.merge_request("team/shop", 5, ME).unwrap();
    let details = &view.details;
    assert_eq!(details.diff_refs.as_ref().unwrap().base_sha, "0123456789abcdef0123456789abcdef01234567");
    assert_eq!(details.head_pipeline.as_ref().unwrap().status, "running");
    assert_eq!(details.force_remove_source_branch, Some(true));
    let approvals = view.approvals.unwrap();
    assert_eq!(approvals.approved_by[0].username, "carl");
    assert_eq!((approvals.user_has_approved, approvals.user_can_approve), (Some(false), Some(true)));
    let files = bitbucket.mr_files("team/shop", 5).unwrap();
    assert!(files[1].deleted_file && files[1].new_path == "b.php");
    assert!(files[2].renamed_file && files[2].old_path == "c.php" && files[2].new_path == "d.php");
    let commits = bitbucket.mr_commits("team/shop", 5).unwrap();
    assert_eq!((commits[0].author_name.as_str(), commits[0].author_email.as_str()), ("Bob Brown", "bob@example.org"));
    assert_eq!(commits[0].title, "Round half up");

    let fields = MrFields {
        source_branch: Some("tax".into()),
        target_branch: Some("main".into()),
        title: Some("Tax rounding".into()),
        reviewer_ids: Some(vec!["{carl}".into()]),
        remove_source_branch: Some(true),
        draft: Some(true),
        ..MrFields::default()
    };
    bitbucket.mr_create("team/shop", &fields).unwrap();
    bitbucket.mr_approve("team/shop", 5, true).unwrap();
    bitbucket.mr_approve("team/shop", 5, false).unwrap();
    assert_eq!(bitbucket.mr_set_open("team/shop", 5, false).unwrap().state, "closed");
    assert!(matches!(bitbucket.mr_set_open("team/shop", 5, true), Err(ProviderError::Unsupported)));
    let options =
        MergeOptions { squash: false, should_remove_source_branch: true, sha: None, method: Some(MergeMethod::Rebase) };
    bitbucket.mr_merge("team/shop", 5, &options).unwrap();

    let requests = requests.lock().unwrap();
    let list = &requests[0].1;
    assert!(list.contains("state+%3D+%22OPEN%22") || list.contains("state%20%3D%20%22OPEN%22"), "{list}");
    assert!(list.contains("reviewers.uuid"), "{list}");
    let body = |method: &str, path: &str| -> serde_json::Value {
        let (_, _, body) = requests
            .iter()
            .find(|(m, p, _)| m == method && p == path)
            .unwrap_or_else(|| panic!("{method} {path}: {requests:?}"));
        serde_json::from_str(body).unwrap_or(serde_json::Value::Null)
    };
    let created = body("POST", "/2.0/repositories/team/shop/pullrequests");
    assert_eq!(created["source"]["branch"]["name"], "tax");
    assert_eq!(created["reviewers"], serde_json::json!([{"uuid": "{carl}"}]));
    assert_eq!((created["draft"].as_bool(), created["close_source_branch"].as_bool()), (Some(true), Some(true)));
    assert!(
        requests.iter().any(|(m, p, _)| m == "DELETE" && p == "/2.0/repositories/team/shop/pullrequests/5/approve")
    );
    assert_eq!(
        body("POST", "/2.0/repositories/team/shop/pullrequests/5/merge"),
        serde_json::json!({"merge_strategy": "fast_forward", "close_source_branch": true})
    );
}

fn issues_api(path: &str, _token: &str) -> Answer {
    if path.starts_with("/2.0/repositories/team/shop/issues?") {
        return (
            200,
            format!(
                r#"{{"values":[{{"id":12,"title":"Totals off","state":"on hold","reporter":{{"uuid":"{ME}","nickname":"ann"}},
                    "assignee":{{"uuid":"{{bob}}","nickname":"bob"}},"content":{{"raw":"Steps"}}}},
                    {{"id":13,"title":"Old","state":"resolved","reporter":{{"uuid":"{ME}","nickname":"ann"}}}}]}}"#
            ),
            vec![],
        );
    }
    if path.starts_with("/2.0/repositories/team/shop/issues/12/comments") {
        return (
            200,
            r#"{"values":[{"id":1,"content":{"raw":""},"user":{"nickname":"bob"}},{"id":2,"content":{"raw":"Seen"},"user":{"nickname":"bob"}}]}"#
                .into(),
            vec![],
        );
    }
    (404, r#"{"type":"error","error":{"message":"Not found"}}"#.into(), vec![])
}

#[test]
fn issues_where_the_tracker_is_on() {
    let (address, seen) = server(issues_api);
    let bitbucket = hosting(&address);
    let found = bitbucket.issues("team/shop", IssueState::Opened, IssueScope::CreatedByMe, "", ME, 1).unwrap();
    assert_eq!(found.items.iter().map(|i| i.state.as_str()).collect::<Vec<_>>(), ["opened", "closed"]);
    assert_eq!(found.items[0].assignees[0].username, "bob");
    let query = seen.lock().unwrap()[0].clone();
    assert!(query.contains("reporter.uuid") && query.contains("on%20hold"), "{query}");
    let notes = bitbucket.issue_notes("team/shop", 12).unwrap();
    assert_eq!(notes.iter().map(|n| n.body.as_str()).collect::<Vec<_>>(), ["Seen"], "changes without text left out");
}

fn pipelines_api(path: &str, _token: &str) -> Answer {
    let pipeline = r#"{"uuid":"{aaaa-1111}","build_number":42,"state":{"name":"COMPLETED","result":{"name":"FAILED"}},
        "target":{"ref_name":"main","commit":{"hash":"abc"}},"trigger":{"name":"PUSH"},"creator":{"nickname":"ann"},
        "created_on":"2026-12-16T10:00:00Z","completed_on":"2026-12-16T10:03:00Z","duration_in_seconds":180}"#;
    if path.starts_with("/2.0/repositories/team/shop/pipelines/?") {
        assert!(path.contains("target.ref_name=main"), "{path}");
        return (200, format!(r#"{{"values":[{pipeline}]}}"#), vec![]);
    }
    if path == "/2.0/repositories/team/shop/pipelines/" {
        return (201, pipeline.replace("COMPLETED", "PENDING"), vec![]);
    }
    if path.starts_with("/2.0/repositories/team/shop/pipelines/%7Baaaa-1111%7D/steps/%7Bbbbb-2222%7D/log") {
        return (200, "+ composer test\n\u{1b}[31mFAILURES!\u{1b}[0m\n".into(), vec![]);
    }
    if path.starts_with("/2.0/repositories/team/shop/pipelines/%7Baaaa-1111%7D/steps/") {
        return (
            200,
            r#"{"values":[{"uuid":"{bbbb-2222}","name":"Tests","state":{"name":"COMPLETED","result":{"name":"FAILED"}},"duration_in_seconds":170}]}"#
                .into(),
            vec![],
        );
    }
    if path.ends_with("/stopPipeline") {
        return (204, String::new(), vec![]);
    }
    if path == "/2.0/repositories/team/shop/pipelines/%7Baaaa-1111%7D" {
        return (200, pipeline.into(), vec![]);
    }
    (404, r#"{"type":"error","error":{"message":"Not found"}}"#.into(), vec![])
}

#[test]
fn pipelines_steps_logs_run_and_stop() {
    let (address, _, requests) = server_with_bodies(pipelines_api);
    let bitbucket = hosting(&address);
    let runs = bitbucket.pipelines("team/shop", Some("main"), 1).unwrap();
    let run = &runs.items[0];
    assert_eq!((run.id.as_str(), run.number, run.status.as_str()), ("{aaaa-1111}", Some(42), "failed"));
    assert_eq!(run.web_url, "https://bitbucket.org/team/shop/pipelines/results/42");
    let view = bitbucket.pipeline("team/shop", "{aaaa-1111}").unwrap();
    assert_eq!((view.jobs[0].name.as_str(), view.jobs[0].status.as_str()), ("Tests", "failed"));
    assert_eq!(bitbucket.job_log("team/shop", "{aaaa-1111}", "{bbbb-2222}").unwrap(), "+ composer test\nFAILURES!");
    let started = bitbucket.pipeline_run("team/shop", "main").unwrap().unwrap();
    assert_eq!(started.status, "pending");
    bitbucket.pipeline_action("team/shop", "{aaaa-1111}", CiAction::Cancel).unwrap();
    assert!(matches!(
        bitbucket.pipeline_action("team/shop", "{aaaa-1111}", CiAction::Retry),
        Err(ProviderError::Unsupported)
    ));
    assert!(matches!(
        bitbucket.job_action("team/shop", "{bbbb-2222}", CiAction::Retry),
        Err(ProviderError::Unsupported)
    ));
    assert!(matches!(bitbucket.pipeline("team/shop", "{../x}"), Err(ProviderError::InvalidInput(_))));
    let requests = requests.lock().unwrap();
    let (_, _, body) =
        requests.iter().find(|(m, p, _)| m == "POST" && p == "/2.0/repositories/team/shop/pipelines/").unwrap();
    let body: serde_json::Value = serde_json::from_str(body).unwrap();
    assert_eq!(body["target"]["ref_name"], "main");
    assert_eq!(body["target"]["type"], "pipeline_ref_target");
}
