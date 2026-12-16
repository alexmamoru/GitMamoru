//! The GitLab client against a stand-in server on localhost: tokens in the
//! header only, errors mapped, pagination read from the headers.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::thread;

use gitmamoru_core::providers::ProviderKind;
use gitmamoru_core::providers::accounts::{self, AccountStatus, Credentials};
use gitmamoru_core::providers::error::ProviderError;
use gitmamoru_core::providers::gitlab::client::GitlabClient;
use gitmamoru_core::providers::hosting::Hosting;
use gitmamoru_core::security::secrets::Token;
use gitmamoru_core::store::accounts::Account;

fn credentials<'a>(instance: &'a str, token: &str) -> Credentials<'a> {
    Credentials { provider: ProviderKind::Gitlab, instance_url: instance, login: None, token: Token::new(token.into()) }
}

/// Status, JSON body and extra headers of a stand-in answer.
type Answer = (u16, String, Vec<(&'static str, String)>);

/// Method, path and body of a request seen by the stand-in.
type Request = (String, String, String);
/// Address, paths seen, and requests seen.
type Stand = (String, Arc<Mutex<Vec<String>>>, Arc<Mutex<Vec<Request>>>);

/// Answers requests with `respond(path, token)` until the test ends; keeps the
/// request lines seen.
fn server(respond: fn(&str, &str) -> Answer) -> (String, Arc<Mutex<Vec<String>>>) {
    let (address, seen, _) = server_with_bodies(respond);
    (address, seen)
}

/// The same, also keeping each request's method and body.
fn server_with_bodies(respond: fn(&str, &str) -> Answer) -> Stand {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let requests = Arc::new(Mutex::new(Vec::new()));
    let log = Arc::clone(&seen);
    let bodies = Arc::clone(&requests);
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut first = String::new();
            reader.read_line(&mut first).unwrap();
            let mut token = String::new();
            let mut length = 0usize;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                    break;
                }
                let lower = line.to_ascii_lowercase();
                if let Some(value) = lower.strip_prefix("private-token:") {
                    token = line[line.len() - value.len()..].trim().to_owned();
                }
                if let Some(value) = lower.strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap_or(0);
                }
            }
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            let mut parts = first.split_whitespace();
            let method = parts.next().unwrap_or_default().to_owned();
            let path = parts.next().unwrap_or_default().to_owned();
            log.lock().unwrap().push(path.clone());
            bodies.lock().unwrap().push((method, path.clone(), String::from_utf8_lossy(&body).into_owned()));
            let (status, body, headers) = respond(&path, &token);
            let mut response = format!(
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
                body.len()
            );
            for (name, value) in headers {
                response.push_str(&format!("{name}: {value}\r\n"));
            }
            response.push_str("\r\n");
            response.push_str(&body);
            let _ = stream.write_all(response.as_bytes());
        }
    });
    (address, seen, requests)
}

fn gitlab(path: &str, token: &str) -> Answer {
    if token != "good" {
        return (401, r#"{"message":"401 Unauthorized"}"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/user") {
        return (
            200,
            r#"{"id":7,"username":"ann","name":"Ann Smith","avatar_url":null,"web_url":"https://x/ann"}"#.into(),
            vec![],
        );
    }
    if path.starts_with("/api/v4/personal_access_tokens/self") {
        return (
            200,
            r#"{"name":"GitMamoru","scopes":["read_api"],"expires_at":"2027-01-31","active":true}"#.into(),
            vec![],
        );
    }
    if path.starts_with("/api/v4/projects?") && path.contains("page=1") {
        return (200, r#"[{"id":1},{"id":2}]"#.into(), vec![("X-Next-Page", "2".into()), ("X-Total", "3".into())]);
    }
    if path.starts_with("/api/v4/projects?") {
        return (200, r#"[{"id":3}]"#.into(), vec![("X-Next-Page", String::new())]);
    }
    if path.starts_with("/api/v4/forbidden") {
        return (403, r#"{"message":"insufficient_scope"}"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/busy") {
        return (429, "{}".into(), vec![("Retry-After", "12".into())]);
    }
    (404, r#"{"message":"404 Not Found"}"#.into(), vec![])
}

#[derive(serde::Deserialize)]
struct Id {
    id: u64,
}

#[test]
fn talks_to_gitlab_with_the_token_in_the_header_only() {
    let (address, seen) = server(gitlab);
    let (instance, user) = accounts::verify(&credentials(&format!("{address}/"), "good")).unwrap();
    assert_eq!(instance, address, "trailing slash removed");
    assert_eq!(user.username, "ann");
    assert!(seen.lock().unwrap().iter().all(|path| !path.contains("good")), "never in the URL");

    // A wrong token is refused as such (GL-ACC-6, GL-ACC-8).
    assert!(matches!(
        accounts::verify(&credentials(&address, "bad")),
        Err(accounts::AccountError::Provider(ProviderError::Unauthorized))
    ));

    let client = GitlabClient::new(&address, Token::new("good".into())).unwrap();
    // Pagination from the headers (GL-API-2).
    let first = client.page::<Id>("/projects", &[("search", "x")], 1).unwrap();
    assert_eq!(first.items.iter().map(|p| p.id).collect::<Vec<_>>(), [1, 2]);
    assert_eq!((first.next, first.total), (Some(2), Some(3)));
    let second = client.page::<Id>("/projects", &[], 2).unwrap();
    assert_eq!(second.next, None);
    // Permission, rate limit and missing resources (GL-API-3, GL-API-4).
    assert!(
        matches!(client.get::<Id>("/forbidden", &[]), Err(ProviderError::Forbidden(m)) if m == "insufficient_scope")
    );
    assert!(matches!(client.get::<Id>("/busy", &[]), Err(ProviderError::RateLimited(Some(12)))));
    assert!(matches!(client.get::<Id>("/nothing", &[]), Err(ProviderError::NotFound)));
}

#[test]
fn account_status_reports_scope_and_refusal() {
    let (address, _) = server(gitlab);
    let account = Account {
        id: 1,
        provider: ProviderKind::Gitlab,
        instance_url: address.clone(),
        user_id: "7".into(),
        username: "ann".into(),
        display_name: None,
        avatar_url: None,
        login: None,
        storage: gitmamoru_core::store::accounts::TokenStorage::Session,
        secret_ref: "x".into(),
    };
    let status = |account: &Account, token: &str| {
        Hosting::for_account(account, Token::new(token.into())).unwrap().status().unwrap()
    };
    match status(&account, "good") {
        AccountStatus::Connected { user, token, missing } => {
            assert_eq!(user.id, "7");
            assert_eq!(token.unwrap().expires_at.as_deref(), Some("2027-01-31"));
            assert_eq!(missing, ["api"], "read_api only");
        }
        other => panic!("{other:?}"),
    }
    assert_eq!(status(&account, "bad"), AccountStatus::TokenRefused);
    // Nothing listens there any more.
    let gone = Account { instance_url: "http://127.0.0.1:9".into(), ..account };
    assert!(matches!(status(&gone, "good"), AccountStatus::Unreachable { .. }));
}

fn projects_api(path: &str, _token: &str) -> Answer {
    let project = r#"{"id":5,"name":"shop_site","name_with_namespace":"web / shop_site",
        "path_with_namespace":"web/shop_site","description":"Subsites","web_url":"https://g/web/shop_site",
        "ssh_url_to_repo":"git@g:web/shop_site.git","http_url_to_repo":"https://g/web/shop_site.git",
        "default_branch":"3.x","visibility":"private","avatar_url":null,"star_count":2,"last_activity_at":"2026-12-01T10:00:00Z",
        "archived":false,"namespace":{"id":9,"name":"web","path":"web","kind":"group","full_path":"web"}}"#;
    if path.starts_with("/api/v4/projects?") {
        assert!(path.contains("membership=true") && path.contains("search=subsites"), "{path}");
        return (200, format!("[{project}]"), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/repository/branches") {
        return (200, r#"[{"name":"3.x","default":true,"protected":true,"commit":{}},{"name":"feature","default":false,"protected":false}]"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/repository/tags") {
        return (200, r#"[{"name":"3.2.0","message":"","commit":{}}]"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/members/all") {
        return (403, r#"{"message":"403 Forbidden"}"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5") {
        return (200, project.into(), vec![]);
    }
    if path.starts_with("/api/v4/groups/9/subgroups") {
        return (200, r#"[{"id":10,"name":"modules","full_path":"web/modules","parent_id":9}]"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/groups?") {
        assert!(path.contains("top_level_only=true"), "{path}");
        return (
            200,
            r#"[{"id":9,"name":"web","full_path":"web","description":"","avatar_url":null,"parent_id":null}]"#.into(),
            vec![],
        );
    }
    (404, "{}".into(), vec![])
}

#[test]
fn projects_groups_refs_and_members() {
    use gitmamoru_core::providers::gitlab::projects;
    let (address, _) = server(projects_api);
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    let found = projects::list(&client, " subsites ", 1).unwrap();
    let project = &found.items[0];
    assert_eq!(project.path_with_namespace, "web/shop_site");
    assert_eq!(project.default_branch.as_deref(), Some("3.x"));
    assert_eq!(project.namespace.kind, "group");
    assert_eq!(project.id, "5");
    let details = projects::details(&client, "5").unwrap();
    assert_eq!(details.project.star_count, 2);
    assert!(details.branches[0].default && details.branches[0].protected);
    assert_eq!(details.tags[0].name, "3.2.0");
    assert_eq!(details.members, None, "not allowed: no members, no error");
    let top = projects::groups(&client, None, 1).unwrap();
    assert_eq!(top.items[0].full_path, "web");
    let sub = projects::groups(&client, Some("9"), 1).unwrap();
    assert_eq!(sub.items[0].parent_id.as_deref(), Some("9"));
}

fn avatar_api(path: &str, _token: &str) -> Answer {
    if path.starts_with("/api/v4/avatar?") {
        assert!(path.contains("size=80"), "{path}");
        if path.contains("ann%40example.org") {
            return (200, r#"{"avatar_url":"https://g/uploads/-/system/user/avatar/3/a.png"}"#.into(), vec![]);
        }
        return (200, r#"{"avatar_url":null}"#.into(), vec![]);
    }
    (404, "{}".into(), vec![])
}

#[test]
fn author_pictures_by_email() {
    let (address, seen) = server(avatar_api);
    use gitmamoru_core::providers::gitlab::accounts::avatar_for_email;
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    assert_eq!(
        avatar_for_email(&client, "ann@example.org", 80).unwrap().as_deref(),
        Some("https://g/uploads/-/system/user/avatar/3/a.png")
    );
    assert_eq!(avatar_for_email(&client, "bob@example.org", 80).unwrap(), None);
    // Not an address: nothing is asked.
    let asked = seen.lock().unwrap().len();
    let hosting = Hosting::connect(ProviderKind::Gitlab, &address, None, Token::new("t".into())).unwrap();
    assert_eq!(hosting.author_avatar("").unwrap(), None);
    assert_eq!(hosting.author_avatar("Bob").unwrap(), None);
    assert_eq!(seen.lock().unwrap().len(), asked);
}

fn mr_api(path: &str, _token: &str) -> Answer {
    let mr = r#"{"id":100,"iid":7,"project_id":5,"title":"Fix menu","state":"opened","draft":true,
        "author":{"id":11,"username":"ann","name":"Ann","avatar_url":null},"source_branch":"fix-menu","target_branch":"3.x",
        "web_url":"https://g/p/-/merge_requests/7","labels":["bug"],"user_notes_count":2,"has_conflicts":false,
        "description":"Fixes the menu.","head_pipeline":{"id":3,"status":"success","web_url":"https://g/p/-/pipelines/3"},
        "diff_refs":{"base_sha":"aaa","head_sha":"bbb","start_sha":"aaa"},"changes_count":"2","reviewers":[]}"#;
    if path.starts_with("/api/v4/projects/5/merge_requests?") {
        assert!(path.contains("state=opened") && path.contains("reviewer_username=me"), "{path}");
        return (200, format!("[{mr}]"), vec![("x-total", "1".into())]);
    }
    if path.starts_with("/api/v4/projects/5/merge_requests/7/diffs") {
        // An older server: no /diffs.
        return (404, r#"{"message":"404 Not found"}"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/merge_requests/7/changes") {
        return (
            200,
            r#"{"changes":[{"old_path":"a.php","new_path":"a.php","diff":"@@ -1 +1 @@"},{"old_path":"b","new_path":"c","renamed_file":true}]}"#.into(),
            vec![],
        );
    }
    if path.starts_with("/api/v4/projects/5/repository/commits/refs%2Fmerge-requests%2F7%2Fmerge") {
        return (200, r#"{"id":"mmm","parent_ids":["ttt","bbb"]}"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/repository/compare?") {
        assert!(path.contains("from=ttt") && path.contains("to=mmm") && path.contains("straight=true"), "{path}");
        return (200, r#"{"commits":[],"diffs":[{"old_path":"a.php","new_path":"a.php","diff":"@@"}]}"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/merge_requests/7/approvals") {
        return (200, r#"{"approved":false,"approvals_required":2,"approvals_left":1,"approved_by":[{"user":{"id":12,"username":"bob","name":"Bob"}}]}"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/merge_requests/7/commits") {
        return (200, r#"[{"id":"bbb","short_id":"bbb","title":"Fix menu","author_name":"Ann","author_email":"ann@example.org"}]"#.into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/merge_requests/7") {
        return (200, mr.into(), vec![]);
    }
    (404, "{}".into(), vec![])
}

#[test]
fn merge_requests_list_details_files_and_approvals() {
    use gitmamoru_core::providers::gitlab::merge_requests;
    use gitmamoru_core::providers::model::{MrScope, MrState};
    let (address, _) = server(mr_api);
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    let page = merge_requests::list(&client, "5", MrState::Opened, MrScope::ReviewRequested, "", "me", 1).unwrap();
    assert_eq!(page.total, Some(1));
    let mr = &page.items[0];
    assert!(mr.draft);
    assert_eq!((mr.source_branch.as_str(), mr.target_branch.as_str()), ("fix-menu", "3.x"));
    let details = merge_requests::details(&client, "5", 7).unwrap();
    assert_eq!(details.summary.iid, 7);
    assert_eq!(details.diff_refs.unwrap().head_sha, "bbb");
    assert_eq!(details.head_pipeline.unwrap().status, "success");
    let files = merge_requests::files(&client, "5", 7).unwrap();
    assert_eq!(files.len(), 2);
    assert!(files[1].renamed_file);
    // GitLab's default view: the merge result against the target branch.
    let head = merge_requests::head_files(&client, "5", 7, "bbb").unwrap().unwrap();
    assert_eq!(head.target_sha, "ttt");
    assert_eq!(head.files.len(), 1);
    // A merge result made for an older commit is not used.
    assert!(merge_requests::head_files(&client, "5", 7, "ccc").unwrap().is_none());
    // No merge result (conflicts): none.
    assert!(merge_requests::head_files(&client, "5", 8, "bbb").unwrap().is_none());
    let approvals = merge_requests::approvals(&client, "5", 7).unwrap().unwrap();
    assert_eq!((approvals.approvals_left, approvals.approved_by[0].username.as_str()), (1, "bob"));
    assert!(!approvals.approved);
    assert_eq!(merge_requests::commits(&client, "5", 7).unwrap()[0].title, "Fix menu");
}

fn mr_write_api(path: &str, _token: &str) -> Answer {
    let mr = r#"{"id":100,"iid":9,"project_id":5,"title":"New","state":"opened",
        "author":{"id":11,"username":"ann","name":"Ann"},"source_branch":"topic","target_branch":"3.x",
        "web_url":"https://g/p/-/merge_requests/9"}"#;
    if path.ends_with("/approve") || path.ends_with("/unapprove") {
        return (201, "{}".into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/labels") {
        return (
            200,
            r##"[{"name":"bug","color":"#d9534f"},{"name":"Accessibility","color":"#428bca"}]"##.into(),
            vec![],
        );
    }
    if path.starts_with("/api/v4/projects/5/merge_requests") {
        return (if path.ends_with("merge_requests") { 201 } else { 200 }, mr.into(), vec![]);
    }
    (404, "{}".into(), vec![])
}

#[test]
fn merge_requests_are_created_changed_approved_merged_and_closed() {
    use gitmamoru_core::providers::gitlab::merge_requests;
    use gitmamoru_core::providers::model::{MergeOptions, MrFields};
    let (address, _, requests) = server_with_bodies(mr_write_api);
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    let body = |at: usize| -> (String, String, serde_json::Value) {
        let (method, path, body) = requests.lock().unwrap()[at].clone();
        (method, path, serde_json::from_str(&body).unwrap_or(serde_json::Value::Null))
    };

    // A new merge request needs its branches and a title.
    let missing = MrFields { title: Some("New".into()), ..MrFields::default() };
    assert!(merge_requests::create(&client, "5", &missing).is_err());
    assert!(requests.lock().unwrap().is_empty(), "refused before asking GitLab");

    let fields = MrFields {
        source_branch: Some("topic".into()),
        target_branch: Some("3.x".into()),
        title: Some("Draft: New".into()),
        description: Some("Why".into()),
        assignee_ids: Some(vec!["11".into()]),
        reviewer_ids: Some(vec!["12".into(), "13".into()]),
        labels: Some(vec!["bug".into(), "drupal 12".into()]),
        remove_source_branch: Some(true),
        squash: None,
        draft: None,
    };
    assert_eq!(merge_requests::create(&client, "5", &fields).unwrap().iid, 9);
    let (method, path, sent) = body(0);
    assert_eq!((method.as_str(), path.as_str()), ("POST", "/api/v4/projects/5/merge_requests"));
    assert_eq!(sent["source_branch"], "topic");
    assert_eq!(sent["labels"], "bug,drupal 12");
    assert_eq!(sent["reviewer_ids"], serde_json::json!([12, 13]));
    assert!(sent.get("squash").is_none(), "unset fields are not sent");

    // An edit sends only what changes; empty lists clear.
    let edit = MrFields { title: Some("New".into()), assignee_ids: Some(vec![]), ..MrFields::default() };
    merge_requests::update(&client, "5", 9, &edit).unwrap();
    let (method, path, sent) = body(1);
    assert_eq!((method.as_str(), path.as_str()), ("PUT", "/api/v4/projects/5/merge_requests/9"));
    assert_eq!(sent, serde_json::json!({"title": "New", "assignee_ids": []}));
    let comma = MrFields { labels: Some(vec!["a,b".into()]), ..MrFields::default() };
    assert!(merge_requests::update(&client, "5", 9, &comma).is_err());

    merge_requests::approve(&client, "5", 9, true).unwrap();
    merge_requests::approve(&client, "5", 9, false).unwrap();
    assert_eq!(body(2).1, "/api/v4/projects/5/merge_requests/9/approve");
    assert_eq!(body(3).1, "/api/v4/projects/5/merge_requests/9/unapprove");

    let options =
        MergeOptions { squash: true, should_remove_source_branch: false, sha: Some("abc123".into()), method: None };
    merge_requests::merge(&client, "5", 9, &options).unwrap();
    let (method, path, sent) = body(4);
    assert_eq!((method.as_str(), path.as_str()), ("PUT", "/api/v4/projects/5/merge_requests/9/merge"));
    assert_eq!(sent, serde_json::json!({"squash": true, "should_remove_source_branch": false, "sha": "abc123"}));
    let bad =
        MergeOptions { squash: false, should_remove_source_branch: false, sha: Some("not a sha".into()), method: None };
    assert!(merge_requests::merge(&client, "5", 9, &bad).is_err());

    merge_requests::set_open(&client, "5", 9, false).unwrap();
    assert_eq!(body(5).2, serde_json::json!({"state_event": "close"}));
    merge_requests::set_open(&client, "5", 9, true).unwrap();
    assert_eq!(body(6).2, serde_json::json!({"state_event": "reopen"}));

    let labels = merge_requests::labels(&client, "5").unwrap();
    assert_eq!(labels.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(), ["Accessibility", "bug"]);
}

fn issues_api(path: &str, _token: &str) -> Answer {
    let issue = r#"{"id":300,"iid":12,"project_id":5,"title":"Menu broken","state":"opened","description":"Steps",
        "author":{"id":11,"username":"ann","name":"Ann"},"assignees":[{"id":12,"username":"bob","name":"Bob"}],
        "labels":["bug"],"web_url":"https://g/p/-/issues/12","user_notes_count":1,"milestone":{"title":"3.1"}}"#;
    if path.starts_with("/api/v4/projects/5/issues?") {
        assert!(
            path.contains("state=closed") && path.contains("scope=assigned_to_me") && path.contains("search=menu"),
            "{path}"
        );
        return (200, format!("[{issue}]"), vec![]);
    }
    if path == "/api/v4/projects/5/issues/12/notes" {
        // A new comment (the list is asked with a query).
        return (
            201,
            r#"{"id":3,"body":"Fixed in !7","author":{"id":11,"username":"ann","name":"Ann"}}"#.into(),
            vec![],
        );
    }
    if path.starts_with("/api/v4/projects/5/issues/12/notes") {
        return (
            200,
            r#"[{"id":1,"body":"added ~bug","author":{"id":11,"username":"ann","name":"Ann"},"system":true},
                {"id":2,"body":"Seen too","author":{"id":12,"username":"bob","name":"Bob"}}]"#
                .into(),
            vec![],
        );
    }
    if path.starts_with("/api/v4/projects/5/issues") {
        return (200, issue.into(), vec![]);
    }
    (404, "{}".into(), vec![])
}

#[test]
fn issues_list_details_notes_and_changes() {
    use gitmamoru_core::providers::gitlab::issues;
    use gitmamoru_core::providers::model::{IssueFields, IssueScope, IssueState};
    let (address, _, requests) = server_with_bodies(issues_api);
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    let found = issues::list(&client, "5", IssueState::Closed, IssueScope::AssignedToMe, " menu ", 1).unwrap();
    assert_eq!(found.items[0].iid, 12);
    let issue = issues::details(&client, "5", 12).unwrap();
    assert_eq!(issue.milestone.unwrap().title, "3.1");
    assert_eq!(issue.assignees[0].username, "bob");
    let notes = issues::notes(&client, "5", 12).unwrap();
    assert!(notes[0].system && !notes[1].system);
    assert!(issues::add_note(&client, "5", 12, "  ").is_err());
    issues::add_note(&client, "5", 12, "Fixed in !7").unwrap();

    assert!(issues::create(&client, "5", &IssueFields::default()).is_err(), "a title is needed");
    let bad_date =
        IssueFields { title: Some("T".into()), due_date: Some("12/31/2026".into()), ..IssueFields::default() };
    assert!(issues::create(&client, "5", &bad_date).is_err());
    let fields = IssueFields {
        title: Some("New".into()),
        labels: Some(vec!["bug".into(), "ui".into()]),
        assignee_ids: Some(vec!["12".into()]),
        due_date: Some("2026-12-31".into()),
        ..IssueFields::default()
    };
    issues::create(&client, "5", &fields).unwrap();
    issues::set_open(&client, "5", 12, false).unwrap();
    let requests = requests.lock().unwrap();
    let writes: Vec<&(String, String, String)> = requests.iter().filter(|(m, _, _)| m != "GET").collect();
    assert_eq!(writes[0].0, "POST");
    assert!(writes[0].1.ends_with("/issues/12/notes"));
    let created: serde_json::Value = serde_json::from_str(&writes[1].2).unwrap();
    assert_eq!(
        created,
        serde_json::json!({"title": "New", "assignee_ids": [12], "labels": "bug,ui", "due_date": "2026-12-31"})
    );
    let closed: serde_json::Value = serde_json::from_str(&writes[2].2).unwrap();
    assert_eq!(closed, serde_json::json!({"state_event": "close"}));
}

fn ci_api(path: &str, _token: &str) -> Answer {
    let pipeline = r#"{"id":40,"status":"failed","ref":"topic","sha":"abc123","web_url":"https://g/p/-/pipelines/40",
        "user":{"id":11,"username":"ann","name":"Ann"},"duration":75.5}"#;
    if path.starts_with("/api/v4/projects/5/pipelines?") {
        assert!(path.contains("ref=topic"), "{path}");
        return (200, format!("[{pipeline}]"), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/pipelines/40/jobs") {
        // Newest first, as GitLab lists them.
        return (
            200,
            r#"[{"id":2,"name":"test","stage":"test","status":"failed","web_url":"w2"},
                {"id":1,"name":"build","stage":"build","status":"success","web_url":"w1","duration":12.0}]"#
                .into(),
            vec![],
        );
    }
    if path.starts_with("/api/v4/projects/5/jobs/2/trace") {
        return (200, "\u{1b}[31;1mERROR\u{1b}[0;m: tests failed\r\n".into(), vec![]);
    }
    if path == "/api/v4/projects/5/pipeline" {
        return (201, pipeline.replace("\"id\":40", "\"id\":41").replace("failed", "pending"), vec![]);
    }
    if path.ends_with("/retry") || path.ends_with("/cancel") || path.ends_with("/play") {
        return (201, "{}".into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/pipelines/40") {
        return (200, pipeline.into(), vec![]);
    }
    (404, "{}".into(), vec![])
}

#[test]
fn pipelines_jobs_logs_and_actions() {
    use gitmamoru_core::providers::gitlab::pipelines;
    use gitmamoru_core::providers::model::CiAction;
    let (address, _, requests) = server_with_bodies(ci_api);
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    let found = pipelines::list(&client, "5", Some("topic"), 1).unwrap();
    assert_eq!((found.items[0].id.as_str(), found.items[0].git_ref.as_str()), ("40", "topic"));
    let details = pipelines::details(&client, "5", "40").unwrap();
    assert_eq!(details.duration, Some(75.5));
    let jobs = pipelines::jobs(&client, "5", "40").unwrap();
    assert_eq!(jobs.iter().map(|j| j.name.as_str()).collect::<Vec<_>>(), ["build", "test"], "oldest first");
    assert_eq!(pipelines::log(&client, "5", "2").unwrap(), "ERROR: tests failed");
    assert!(pipelines::run(&client, "5", "bad ref").is_err());
    assert_eq!(pipelines::run(&client, "5", "topic").unwrap().status, "pending");
    pipelines::pipeline_action(&client, "5", "40", CiAction::Retry).unwrap();
    pipelines::job_action(&client, "5", "2", CiAction::Cancel).unwrap();
    pipelines::job_action(&client, "5", "3", CiAction::Play).unwrap();
    assert!(pipelines::pipeline_action(&client, "5", "40", CiAction::Play).is_err());
    let paths: Vec<String> =
        requests.lock().unwrap().iter().filter(|(m, _, _)| m == "POST").map(|(_, p, b)| format!("{p} {b}")).collect();
    assert!(paths[0].starts_with("/api/v4/projects/5/pipeline ") && paths[0].contains("\"ref\""), "{paths:?}");
    assert!(paths[1].starts_with("/api/v4/projects/5/pipelines/40/retry"));
    assert!(paths[2].starts_with("/api/v4/projects/5/jobs/2/cancel"));
    assert!(paths[3].starts_with("/api/v4/projects/5/jobs/3/play"));
}

fn releases_api(path: &str, _token: &str) -> Answer {
    let release = r#"{"tag_name":"v3.1.0","name":"3.1.0","description":"Notes","released_at":"2026-12-01T10:00:00Z",
        "author":{"id":11,"username":"ann","name":"Ann"},"commit":{"id":"abc","short_id":"abc","title":"Bump"},
        "assets":{"links":[{"name":"Package","url":"https://g/pkg.zip","link_type":"package"}],
                  "sources":[{"format":"zip","url":"https://g/src.zip"}]},
        "_links":{"self":"https://g/p/-/releases/v3.1.0"}}"#;
    if path.starts_with("/api/v4/projects/5/releases?") {
        return (200, format!("[{release}]"), vec![]);
    }
    if path.starts_with("/api/v4/projects/5/releases/v3.1.0") || path == "/api/v4/projects/5/releases" {
        return (if path.ends_with("releases") { 201 } else { 200 }, release.into(), vec![]);
    }
    (404, "{}".into(), vec![])
}

#[test]
fn releases_list_details_and_create() {
    use gitmamoru_core::providers::gitlab::releases;
    use gitmamoru_core::providers::model::NewRelease;
    let (address, _, requests) = server_with_bodies(releases_api);
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    let found = releases::list(&client, "5", 1).unwrap();
    assert_eq!(found.items[0].tag_name, "v3.1.0");
    let release = releases::details(&client, "5", "v3.1.0").unwrap();
    assert_eq!(release.assets.links[0].name, "Package");
    assert_eq!(release.assets.sources[0].format, "zip");
    assert_eq!(release.links.web.as_deref(), Some("https://g/p/-/releases/v3.1.0"));
    assert!(releases::details(&client, "5", "bad tag").is_err());
    let new = NewRelease {
        tag_name: "v3.1.0".into(),
        git_ref: Some("main".into()),
        name: Some("3.1.0".into()),
        description: None,
    };
    releases::create(&client, "5", &new).unwrap();
    let requests = requests.lock().unwrap();
    let (method, path, body) = requests.last().unwrap();
    assert_eq!((method.as_str(), path.as_str()), ("POST", "/api/v4/projects/5/releases"));
    let sent: serde_json::Value = serde_json::from_str(body).unwrap();
    assert_eq!(sent, serde_json::json!({"tag_name": "v3.1.0", "ref": "main", "name": "3.1.0"}));
}

static ASKED: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

fn slow_down_once(path: &str, _token: &str) -> Answer {
    let n = ASKED.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    if path.starts_with("/api/v4/projects/5/releases") && n == 0 {
        return (429, r#"{"message":"Retry later"}"#.into(), vec![("retry-after", "1".into())]);
    }
    if path.starts_with("/api/v4/projects/5/releases") {
        return (200, "[]".into(), vec![]);
    }
    if path.starts_with("/api/v4/projects/9") {
        return (429, r#"{"message":"Retry later"}"#.into(), vec![("retry-after", "60".into())]);
    }
    (404, r#"{"message":"404 Not Found"}"#.into(), vec![])
}

#[test]
fn a_short_wait_is_waited_out_once_and_errors_say_what_gitlab_meant() {
    use gitmamoru_core::error::{AppError, ErrorCode};
    use gitmamoru_core::providers::gitlab::{projects, releases};
    let (address, seen) = server(slow_down_once);
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    // 429 with "retry after 1 s", then the answer.
    assert!(releases::list(&client, "5", 1).unwrap().items.is_empty());
    assert_eq!(seen.lock().unwrap().len(), 2);
    // A long wait is reported, not waited.
    let err = AppError::from(projects::project(&client, "9").unwrap_err());
    assert_eq!(err.code, ErrorCode::RateLimited);
    assert!(err.detail.unwrap().contains("60"));
    assert_eq!(seen.lock().unwrap().len(), 3);
    // GitLab's own codes, not Git's.
    let err = AppError::from(projects::project(&client, "7").unwrap_err());
    assert_eq!(err.code, ErrorCode::ProviderNotFound);
    let err = AppError::from(ProviderError::Unauthorized);
    assert_eq!(err.code, ErrorCode::TokenRefused);
}
