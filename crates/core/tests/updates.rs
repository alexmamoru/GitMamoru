//! Finding and downloading a new version against a stand-in server.

mod common;

use common::stand_in::{Answer, server};
use gitmamoru_core::updates::{self, Feed, PackageKind, UpdateError, checksum, package_name};

const GOOD: &str = "package bytes";
/// SHA-256 of [`GOOD`].
fn digest() -> String {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("x"), GOOD).unwrap();
    checksum(&dir.path().join("x")).unwrap()
}

fn release(address: &str, version: &str, digest: &str, extra: &str) -> String {
    let assets: Vec<String> = [PackageKind::Deb, PackageKind::Rpm, PackageKind::Dmg]
        .into_iter()
        .map(|kind| {
            let name = package_name(kind, version);
            format!(
                r#"{{"name":"{name}","size":13,"digest":"sha256:{digest}","browser_download_url":"{address}/dl/{name}"}}"#
            )
        })
        .collect();
    format!(
        r#"{{"tag_name":"v{version}","html_url":"https://example.org/v{version}","published_at":"2026-12-20T10:00:00Z",
            "assets":[{}]{extra}}}"#,
        assets.join(",")
    )
}

fn api(path: &str, token: &str) -> Answer {
    assert!(token.is_empty(), "no account is used");
    // The stand-in does not know its address; `{A}` is told in the path.
    let (address, rest) = path.trim_start_matches('/').split_once("/x/").unwrap_or(("", path));
    let address = format!("http://{address}/{address}/x");
    if rest.starts_with("releases?") {
        let list = [
            release(&address, "1.2.0", &digest(), ""),
            release(&address, "1.10.0", &digest(), ""),
            release(&address, "3.0.0", &digest(), r#","prerelease":true"#),
            release(&address, "4.0.0", &digest(), r#","draft":true"#),
        ];
        return (200, format!("[{}]", list.join(",")), vec![]);
    }
    match rest {
        "releases/tags/v1.10.0" => (200, release(&address, "1.10.0", &digest(), ""), vec![]),
        "releases/tags/v1.2.0" => (200, release(&address, "1.2.0", &"0".repeat(64), ""), vec![]),
        "releases/tags/v1.3.0" => (200, release("http://elsewhere.example", "1.3.0", &digest(), ""), vec![]),
        _ if rest.starts_with("dl/GitMamoru") => (200, GOOD.into(), vec![]),
        _ => (404, r#"{"message":"Not Found"}"#.into(), vec![]),
    }
}

#[test]
fn new_versions_are_found_downloaded_and_checked() {
    for kind in [PackageKind::Deb, PackageKind::Rpm, PackageKind::Dmg] {
        found_downloaded_and_checked(kind);
    }
}

fn found_downloaded_and_checked(kind: PackageKind) {
    let (address, seen) = server(api);
    let host = address.trim_start_matches("http://");
    let feed = Feed { api: format!("{address}/{host}/x"), downloads: format!("{address}/{host}/x/dl/"), kind };

    let found = updates::check(&feed, "1.1.2").unwrap().unwrap();
    assert_eq!(found.version, "1.10.0", "by number; drafts and pre-releases left out");
    assert!(found.has_package);
    assert_eq!(updates::check(&feed, "1.10.0").unwrap(), None);
    assert_eq!(updates::check(&feed, "2.0.0").unwrap(), None);

    let folder = tempfile::tempdir().unwrap();
    let files = || std::fs::read_dir(folder.path()).unwrap().count();
    let mut last = (0, 0);
    let package = updates::download(&feed, "1.10.0", folder.path(), |got, all| last = (got, all)).unwrap();
    assert_eq!(std::fs::read_to_string(&package.path).unwrap(), GOOD);
    assert!(package.path.ends_with(package_name(kind, "1.10.0")));
    assert_eq!((package.checksum, last), (digest(), (13, 13)));

    // Already there: not downloaded again. Damaged: downloaded again.
    let asked = |seen: &Vec<String>| seen.iter().filter(|p| p.contains("/dl/")).count();
    updates::download(&feed, "1.10.0", folder.path(), |_, _| {}).unwrap();
    assert_eq!(asked(&seen.lock().unwrap()), 1);
    std::fs::write(&package.path, "damaged").unwrap();
    updates::download(&feed, "1.10.0", folder.path(), |_, _| {}).unwrap();
    assert_eq!(std::fs::read_to_string(&package.path).unwrap(), GOOD);

    // A wrong checksum leaves no file behind.
    let wrong = updates::download(&feed, "1.2.0", folder.path(), |_, _| {});
    assert!(matches!(wrong, Err(UpdateError::Checksum)));
    assert_eq!(files(), 1);
    // Packages come from the project's releases only.
    assert!(matches!(updates::download(&feed, "1.3.0", folder.path(), |_, _| {}), Err(UpdateError::NoPackage)));
    assert!(updates::download(&feed, "../../x", folder.path(), |_, _| {}).is_err());
}
