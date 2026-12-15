//! The GitLab client against a stand-in server on localhost: tokens in the
//! header only, errors mapped, pagination read from the headers.

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::thread;

use gitmamoru_core::providers::gitlab::accounts::{self, AccountStatus};
use gitmamoru_core::providers::gitlab::client::{GitlabClient, GitlabError};
use gitmamoru_core::security::secrets::Token;
use gitmamoru_core::store::accounts::Account;

/// Status, JSON body and extra headers of a stand-in answer.
type Answer = (u16, String, Vec<(&'static str, String)>);

/// Answers requests with `respond(path, token)` until the test ends; keeps the
/// request lines seen.
fn server(respond: fn(&str, &str) -> Answer) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = Arc::clone(&seen);
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut first = String::new();
            reader.read_line(&mut first).unwrap();
            let mut token = String::new();
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                    break;
                }
                if let Some(value) = line.to_ascii_lowercase().strip_prefix("private-token:") {
                    token = value.trim().to_owned();
                }
            }
            let path = first.split_whitespace().nth(1).unwrap_or_default().to_owned();
            log.lock().unwrap().push(path.clone());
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
    (address, seen)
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
    let (instance, user) = accounts::verify(&format!("{address}/"), &Token::new("good".into())).unwrap();
    assert_eq!(instance, address, "trailing slash removed");
    assert_eq!(user.username, "ann");
    assert!(seen.lock().unwrap().iter().all(|path| !path.contains("good")), "never in the URL");

    // A wrong token is refused as such (GL-ACC-6, GL-ACC-8).
    assert!(matches!(
        accounts::verify(&address, &Token::new("bad".into())),
        Err(accounts::AccountError::Gitlab(GitlabError::Unauthorized))
    ));

    let client = GitlabClient::new(&address, Token::new("good".into())).unwrap();
    // Pagination from the headers (GL-API-2).
    let first = client.page::<Id>("/projects", &[("search", "x")], 1).unwrap();
    assert_eq!(first.items.iter().map(|p| p.id).collect::<Vec<_>>(), [1, 2]);
    assert_eq!((first.next, first.total), (Some(2), Some(3)));
    let second = client.page::<Id>("/projects", &[], 2).unwrap();
    assert_eq!(second.next, None);
    // Permission, rate limit and missing resources (GL-API-3, GL-API-4).
    assert!(matches!(client.get::<Id>("/forbidden", &[]), Err(GitlabError::Forbidden(m)) if m == "insufficient_scope"));
    assert!(matches!(client.get::<Id>("/busy", &[]), Err(GitlabError::RateLimited(Some(12)))));
    assert!(matches!(client.get::<Id>("/nothing", &[]), Err(GitlabError::NotFound)));
}

#[test]
fn account_status_reports_scope_and_refusal() {
    let (address, _) = server(gitlab);
    let account = Account {
        id: 1,
        provider: "gitlab".into(),
        instance_url: address.clone(),
        user_id: "7".into(),
        username: "ann".into(),
        display_name: None,
        avatar_url: None,
        storage: gitmamoru_core::store::accounts::TokenStorage::Session,
        secret_ref: "x".into(),
    };
    match accounts::status(&account, Token::new("good".into())).unwrap() {
        AccountStatus::Connected { user, token, missing_scope } => {
            assert_eq!(user.id, 7);
            assert_eq!(token.unwrap().expires_at.as_deref(), Some("2027-01-31"));
            assert!(missing_scope, "read_api only");
        }
        other => panic!("{other:?}"),
    }
    assert_eq!(accounts::status(&account, Token::new("bad".into())).unwrap(), AccountStatus::TokenRefused);
    // Nothing listens there any more.
    let gone = Account { instance_url: "http://127.0.0.1:9".into(), ..account };
    assert!(matches!(accounts::status(&gone, Token::new("good".into())).unwrap(), AccountStatus::Unreachable { .. }));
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
        return (200, r#"[{"id":9,"name":"web","full_path":"web","description":"","avatar_url":null,"parent_id":null}]"#.into(), vec![]);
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
    assert_eq!(projects::project(&client, 5).unwrap().star_count, 2);
    let (branches, tags) = projects::refs(&client, 5).unwrap();
    assert!(branches[0].default && branches[0].protected);
    assert_eq!(tags[0].name, "3.2.0");
    assert_eq!(projects::members(&client, 5).unwrap(), None, "not allowed: no members, no error");
    let top = projects::groups(&client, None, 1).unwrap();
    assert_eq!(top.items[0].full_path, "web");
    let sub = projects::groups(&client, Some(9), 1).unwrap();
    assert_eq!(sub.items[0].parent_id, Some(9));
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
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    assert_eq!(
        accounts::avatar_for_email(&client, "ann@example.org", 80).unwrap().as_deref(),
        Some("https://g/uploads/-/system/user/avatar/3/a.png")
    );
    assert_eq!(accounts::avatar_for_email(&client, "bob@example.org", 80).unwrap(), None);
    // Not an address: nothing is asked.
    let asked = seen.lock().unwrap().len();
    assert_eq!(accounts::avatar_for_email(&client, "", 80).unwrap(), None);
    assert_eq!(accounts::avatar_for_email(&client, "Bob", 80).unwrap(), None);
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
    use gitmamoru_core::providers::gitlab::merge_requests::{self, MrScope, MrState};
    let (address, _) = server(mr_api);
    let client = GitlabClient::new(&address, Token::new("t".into())).unwrap();
    let page = merge_requests::list(&client, 5, MrState::Opened, MrScope::ReviewRequested, "", "me", 1).unwrap();
    assert_eq!(page.total, Some(1));
    let mr = &page.items[0];
    assert!(mr.draft);
    assert_eq!((mr.source_branch.as_str(), mr.target_branch.as_str()), ("fix-menu", "3.x"));
    let details = merge_requests::details(&client, 5, 7).unwrap();
    assert_eq!(details.summary.iid, 7);
    assert_eq!(details.diff_refs.unwrap().head_sha, "bbb");
    assert_eq!(details.head_pipeline.unwrap().status, "success");
    let files = merge_requests::files(&client, 5, 7).unwrap();
    assert_eq!(files.len(), 2);
    assert!(files[1].renamed_file);
    let approvals = merge_requests::approvals(&client, 5, 7).unwrap().unwrap();
    assert_eq!((approvals.approvals_left, approvals.approved_by[0].username.as_str()), (1, "bob"));
    assert!(!approvals.approved);
    assert_eq!(merge_requests::commits(&client, 5, 7).unwrap()[0].title, "Fix menu");
}
