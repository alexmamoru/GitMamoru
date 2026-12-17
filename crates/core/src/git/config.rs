//! Reading Git configuration and editing the user identity (REPO-11..13, SET-4).

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::{Git, GitError, RunOptions};
use crate::security::redact::redact_config_value;

const MAX_IDENTITY_LEN: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ConfigEntry {
    /// `system`, `global`, `profile`, `local`, `worktree` or `command`.
    pub scope: String,
    /// Where the value comes from, e.g. `file:.git/config`.
    pub origin: String,
    pub key: String,
    /// `None` for a key written without `=`, which Git reads as `true`.
    /// Values that may hold secrets are masked.
    pub value: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ScopedValue {
    pub value: String,
    pub scope: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Identity {
    pub name: Option<ScopedValue>,
    pub email: Option<ScopedValue>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    /// `~/.gitconfig` (or `$XDG_CONFIG_HOME/git/config`).
    Global,
    /// `.git/config` of the repository given as working directory.
    Local,
}

impl Scope {
    fn flag(self) -> &'static str {
        match self {
            Scope::Global => "--global",
            Scope::Local => "--local",
        }
    }
}

/// The effective configuration seen from `cwd`, in Git's reading order.
pub fn list(git: &Git, cwd: &Path) -> Result<Vec<ConfigEntry>, GitError> {
    let output = git.run(cwd, ["config", "-z", "--list", "--show-origin", "--show-scope"])?;
    let mut entries = parse(output.stdout_str()?)?;
    if let Some(profile) = git.profile() {
        // The file that carries the profile's settings is ours: its values are
        // named after the profile, and how it includes the user's files is left out.
        entries.retain(|e| !(e.key == "include.path" && profile.is_origin(&e.origin)));
        for entry in entries.iter_mut().filter(|e| profile.is_origin(&e.origin)) {
            entry.scope = "profile".to_owned();
        }
    }
    Ok(entries)
}

/// Parses `scope\0origin\0key\nvalue\0` triples.
pub fn parse(output: &str) -> Result<Vec<ConfigEntry>, GitError> {
    let fields: Vec<&str> = output.split('\0').filter(|f| !f.is_empty()).collect();
    let triples = fields.chunks(3);
    triples
        .map(|chunk| {
            let [scope, origin, item] = chunk else {
                return Err(GitError::Unexpected("config list record"));
            };
            let (key, value) = match item.split_once('\n') {
                Some((key, value)) => (key, Some(value)),
                None => (*item, None),
            };
            Ok(ConfigEntry {
                scope: (*scope).to_owned(),
                origin: (*origin).to_owned(),
                key: key.to_owned(),
                value: value.map(|v| redact_config_value(key, v).into_owned()),
            })
        })
        .collect()
}

/// The identity Git would use, from an effective configuration list.
pub fn identity_from(entries: &[ConfigEntry]) -> Identity {
    // Later entries override earlier ones.
    let last =
        |key: &str| {
            entries.iter().rev().find(|e| e.key == key).and_then(|e| {
                e.value.as_ref().map(|value| ScopedValue { value: value.clone(), scope: e.scope.clone() })
            })
        };
    Identity { name: last("user.name"), email: last("user.email") }
}

/// The identity in the global configuration only, without the profile's.
pub fn global_identity(git: &Git) -> Result<Identity, GitError> {
    let git = git.clone().with_profile(None);
    let get = |key: &str| -> Result<Option<ScopedValue>, GitError> {
        let output =
            git.run_with(Path::new("/"), ["config", "--global", "--get", key], RunOptions::read().ok_codes(&[0, 1]))?;
        if output.code != 0 {
            return Ok(None);
        }
        let value = output.stdout_str()?.trim_end_matches('\n').to_owned();
        Ok(Some(ScopedValue { value, scope: "global".to_owned() }))
    };
    Ok(Identity { name: get("user.name")?, email: get("user.email")? })
}

/// Whether `value` can be a name or an e-mail of a commit author.
pub fn validate(value: &str) -> Result<(), GitError> {
    if value.chars().count() > MAX_IDENTITY_LEN {
        return Err(GitError::InvalidInput("the value is too long"));
    }
    if value.chars().any(char::is_control) {
        return Err(GitError::InvalidInput("the value contains control characters"));
    }
    if value.contains(['<', '>']) {
        return Err(GitError::InvalidInput("the value contains '<' or '>'"));
    }
    Ok(())
}

/// Sets `user.name` and `user.email` in `scope`. An empty value removes the
/// key from that scope, so a lower scope applies again. For `Scope::Local`,
/// `cwd` must be inside the repository.
pub fn set_identity(git: &Git, scope: Scope, cwd: &Path, name: &str, email: &str) -> Result<(), GitError> {
    let (name, email) = (name.trim(), email.trim());
    validate(name)?;
    validate(email)?;
    // A profile stands in for the global file; the user's own one is meant.
    let git = &git.clone().with_profile(None);
    for (key, value) in [("user.name", name), ("user.email", email)] {
        if value.is_empty() {
            // Exit code 5: the key was not set, which is the wanted outcome.
            git.run_with(cwd, ["config", scope.flag(), "--unset-all", key], RunOptions::write().ok_codes(&[0, 5]))?;
        } else {
            git.run_with(cwd, ["config", scope.flag(), key, value], RunOptions::write())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_scopes_origins_and_valueless_keys() {
        let output = "global\0file:/home/u/.gitconfig\0user.name\nAnn Lee\0local\0file:.git/config\0core.bare\nfalse\0local\0file:.git/config\0x.flag\0local\0file:.git/config\0remote.o.url\nhttps://u:p@h/r\0";
        let entries = parse(output).unwrap();
        assert_eq!(entries.len(), 4);
        assert_eq!(entries[0].scope, "global");
        assert_eq!(entries[0].value.as_deref(), Some("Ann Lee"));
        assert_eq!(entries[2].key, "x.flag");
        assert_eq!(entries[2].value, None);
        assert_eq!(entries[3].value.as_deref(), Some("https://u:***@h/r"));
    }

    #[test]
    fn value_may_contain_newlines() {
        let entries = parse("local\0file:.git/config\0alias.x\n!echo a\necho b\0").unwrap();
        assert_eq!(entries[0].value.as_deref(), Some("!echo a\necho b"));
    }

    #[test]
    fn rejects_incomplete_triples() {
        assert!(parse("local\0file:.git/config\0").is_err());
    }

    #[test]
    fn identity_uses_the_last_value() {
        let entries =
            parse("global\0f\0user.name\nGlobal\0global\0f\0user.email\ng@x\0local\0f\0user.name\nLocal\0").unwrap();
        let identity = identity_from(&entries);
        assert_eq!(identity.name, Some(ScopedValue { value: "Local".into(), scope: "local".into() }));
        assert_eq!(identity.email, Some(ScopedValue { value: "g@x".into(), scope: "global".into() }));
    }

    #[test]
    fn validates_identity_values() {
        assert!(validate("Ann Lee").is_ok());
        assert!(validate("ann@example.org").is_ok());
        assert!(validate("Ann\nLee").is_err());
        assert!(validate("<ann@x>").is_err());
        assert!(validate(&"a".repeat(MAX_IDENTITY_LEN + 1)).is_err());
    }
}
