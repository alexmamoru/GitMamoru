//! A profile's commit identity and SSH key as Git configuration (PROF-3, 4).
//!
//! The values go into a file that takes the place of the user's global
//! configuration (`GIT_CONFIG_GLOBAL`) and includes it first. They win over
//! `~/.gitconfig`, and a repository's own configuration wins over them,
//! because Git itself applies the order. Neither the user's files nor the
//! repositories are changed.

use std::path::{Path, PathBuf};

use super::GitError;
use crate::store::profiles::Profile;

/// The profile a Git command runs for: askpass uses the accounts of that one,
/// even when the user has switched to another meanwhile.
pub const PROFILE_VAR: &str = "GITMAMORU_PROFILE";

/// Environment of commands run for a profile.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProfileEnv {
    pub id: i64,
    /// The profile's configuration file; `None` when it sets nothing.
    config: Option<PathBuf>,
    ssh_key: bool,
}

impl ProfileEnv {
    pub fn vars(&self) -> Vec<(&'static str, String)> {
        let mut vars = vec![(PROFILE_VAR, self.id.to_string())];
        if let Some(config) = &self.config {
            vars.push(("GIT_CONFIG_GLOBAL", config.to_string_lossy().into_owned()));
        }
        vars
    }

    /// Variables that would win over the profile's key.
    pub fn cleared(&self) -> &'static [&'static str] {
        if self.ssh_key { &["GIT_SSH_COMMAND"] } else { &[] }
    }

    /// Whether a configuration entry comes from the profile.
    pub fn is_origin(&self, origin: &str) -> bool {
        self.config.as_deref().is_some_and(|config| origin.strip_prefix("file:").map(Path::new) == Some(config))
    }
}

/// The user's global configuration files, in Git's reading order.
pub fn user_config_files() -> Vec<PathBuf> {
    let var = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from);
    if let Some(file) = var("GIT_CONFIG_GLOBAL") {
        return vec![file];
    }
    let home = var("HOME");
    let xdg = var("XDG_CONFIG_HOME").or_else(|| home.as_ref().map(|h| h.join(".config")));
    [xdg.map(|dir| dir.join("git/config")), home.map(|h| h.join(".gitconfig"))].into_iter().flatten().collect()
}

fn config_value(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
}

/// The SSH command that offers the profile's key. `IdentitiesOnly` keeps the
/// other keys of the agent out; a shared connection could have been opened
/// with another key, so none is used. `-o IdentityFile` is taken over `-i`
/// because SSH ignores a missing `-i` file and falls back to the default keys.
fn ssh_command(key: &str) -> String {
    let option = format!("IdentityFile=\"{}\"", key.replace('%', "%%"));
    format!("ssh -o '{}' -o IdentitiesOnly=yes -o ControlPath=none", option.replace('\'', "'\\''"))
}

/// Checks a key file chosen by the user and gives the path to store. The
/// public half next to its private key stands for the private one.
pub fn check_ssh_key(path: &str) -> Result<String, GitError> {
    let path = path.trim();
    if !path.starts_with('/') || path.chars().any(char::is_control) || path.contains(['"', '\\']) || path.contains("${")
    {
        return Err(GitError::NotAnSshKey);
    }
    let kind = |path: &str| -> Option<bool> {
        use std::io::Read;
        let mut start = Vec::new();
        std::fs::File::open(path).ok()?.take(4096).read_to_end(&mut start).ok()?;
        let start = String::from_utf8_lossy(&start);
        if start.contains("PRIVATE KEY-----") {
            return Some(true);
        }
        let public = ["ssh-", "ecdsa-", "sk-ssh-", "sk-ecdsa-"].iter().any(|prefix| start.starts_with(prefix));
        public.then_some(false)
    };
    match kind(path) {
        Some(true) => Ok(path.to_owned()),
        // Alone, a public key selects one of the agent's keys.
        Some(false) => {
            Ok(path.strip_suffix(".pub").filter(|private| kind(private) == Some(true)).unwrap_or(path).to_owned())
        }
        None => Err(GitError::NotAnSshKey),
    }
}

fn file_name(id: i64) -> String {
    format!("profile-{id}.gitconfig")
}

/// Writes the profile's configuration into `dir` and gives the environment
/// that applies it. `base` are the user's global files.
///
/// A lock file stays next to it: `git config --global` in a terminal of the
/// profile then fails instead of writing settings only this profile would see.
pub fn prepare(profile: &Profile, dir: &Path, base: &[PathBuf]) -> std::io::Result<ProfileEnv> {
    let file = dir.join(file_name(profile.id));
    let lock = dir.join(format!("{}.lock", file_name(profile.id)));
    let mut env = ProfileEnv { id: profile.id, config: None, ssh_key: profile.ssh_key.is_some() };
    let name = profile.user_name.as_deref();
    let email = profile.user_email.as_deref();
    let sets_nothing = name.is_none() && email.is_none() && profile.ssh_key.is_none();
    // Terminals opened earlier may still name the file: it stays, without the settings.
    if sets_nothing && !file.exists() {
        return Ok(env);
    }
    let mut text = "# Written by GitMamoru from the profile's settings; changes here are lost.\n".to_owned();
    for path in base {
        text.push_str(&format!("[include]\n\tpath = {}\n", config_value(&path.to_string_lossy())));
    }
    if name.is_some() || email.is_some() {
        text.push_str("[user]\n");
        for (key, value) in [("name", name), ("email", email)] {
            if let Some(value) = value {
                text.push_str(&format!("\t{key} = {}\n", config_value(value)));
            }
        }
    }
    if let Some(key) = &profile.ssh_key {
        text.push_str(&format!("[core]\n\tsshCommand = {}\n", config_value(&ssh_command(key))));
    }
    std::fs::create_dir_all(dir)?;
    let new = dir.join(format!("{}.new", file_name(profile.id)));
    std::fs::write(&new, text)?;
    std::fs::rename(&new, &file)?;
    std::fs::write(&lock, "Keeps `git config --global` from writing here; use `git config --file ~/.gitconfig`.\n")?;
    env.config = (!sets_nothing).then_some(file);
    Ok(env)
}

/// Removes the files of a deleted profile.
pub fn forget(id: i64, dir: &Path) {
    let _ = std::fs::remove_file(dir.join(file_name(id)));
    let _ = std::fs::remove_file(dir.join(format!("{}.lock", file_name(id))));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_checked_and_public_halves_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let path = |name: &str| dir.path().join(name).to_string_lossy().into_owned();
        std::fs::write(path("id"), "-----BEGIN OPENSSH PRIVATE KEY-----\n").unwrap();
        std::fs::write(path("id.pub"), "ssh-ed25519 AAAA me\n").unwrap();
        std::fs::write(path("agent.pub"), "ssh-ed25519 AAAA me\n").unwrap();
        std::fs::write(path("notes"), "hello").unwrap();
        assert_eq!(check_ssh_key(&path("id")).unwrap(), path("id"));
        assert_eq!(check_ssh_key(&path("id.pub")).unwrap(), path("id"));
        assert_eq!(check_ssh_key(&path("agent.pub")).unwrap(), path("agent.pub"));
        for bad in [path("notes"), path("missing"), "id".into(), path("a\"b"), path("${HOME}")] {
            assert!(check_ssh_key(&bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn ssh_command_quotes_the_path() {
        assert_eq!(
            ssh_command("/home/u/my keys/it's 5%"),
            "ssh -o 'IdentityFile=\"/home/u/my keys/it'\\''s 5%%\"' -o IdentitiesOnly=yes -o ControlPath=none"
        );
    }
}
