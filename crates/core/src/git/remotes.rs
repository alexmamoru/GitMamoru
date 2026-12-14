//! Listing remotes (REMOTE-1). Editing arrives in Phase 4.

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::{Git, GitError, RunOptions};
use crate::security::redact::redact;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Remote {
    pub name: String,
    /// Fetch URL with credentials masked.
    pub fetch_url: Option<String>,
    /// Push URL when it differs from the fetch URL, credentials masked.
    pub push_url: Option<String>,
}

pub fn list(git: &Git, root: &Path) -> Result<Vec<Remote>, GitError> {
    // Exit code 1 means no remote is configured.
    let output = git.run_with(
        root,
        ["config", "-z", "--get-regexp", r"^remote\..+\.(url|pushurl)$"],
        RunOptions::read().ok_codes(&[0, 1]),
    )?;
    parse(output.stdout_str()?)
}

/// Parses `key\nvalue\0` records. Remote names may contain dots, so the name
/// is what lies between `remote.` and the final `.url` / `.pushurl`.
pub fn parse(output: &str) -> Result<Vec<Remote>, GitError> {
    let mut remotes: Vec<Remote> = Vec::new();
    for record in output.split('\0').filter(|r| !r.is_empty()) {
        let (key, value) = record.split_once('\n').ok_or(GitError::Unexpected("remote config record"))?;
        let rest = key.strip_prefix("remote.").ok_or(GitError::Unexpected("remote config key"))?;
        let (name, is_push) = match (rest.strip_suffix(".pushurl"), rest.strip_suffix(".url")) {
            (Some(name), _) => (name, true),
            (None, Some(name)) => (name, false),
            (None, None) => return Err(GitError::Unexpected("remote config key")),
        };
        let index = match remotes.iter().position(|r| r.name == name) {
            Some(index) => index,
            None => {
                remotes.push(Remote { name: name.to_owned(), fetch_url: None, push_url: None });
                remotes.len() - 1
            }
        };
        let remote = &mut remotes[index];
        // Git uses the first `url` for fetching; later ones are push-only extras.
        let slot = if is_push { &mut remote.push_url } else { &mut remote.fetch_url };
        if slot.is_none() {
            *slot = Some(redact(value).into_owned());
        }
    }
    Ok(remotes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_names_with_dots_and_masks_credentials() {
        let output = "remote.origin.url\nhttps://u:tok@h/r.git\0remote.my.mirror.url\ngit@h:r.git\0remote.origin.pushurl\nssh://git@h/r.git\0remote.origin.url\nhttps://second/r.git\0";
        let remotes = parse(output).unwrap();
        assert_eq!(
            remotes,
            [
                Remote {
                    name: "origin".into(),
                    fetch_url: Some("https://u:***@h/r.git".into()),
                    push_url: Some("ssh://git@h/r.git".into()),
                },
                Remote { name: "my.mirror".into(), fetch_url: Some("git@h:r.git".into()), push_url: None },
            ]
        );
    }

    #[test]
    fn empty_output_means_no_remotes() {
        assert_eq!(parse("").unwrap(), []);
    }

    #[test]
    fn rejects_malformed_records() {
        assert!(parse("remote.origin.url").is_err());
        assert!(parse("core.bare\nfalse\0").is_err());
    }
}
