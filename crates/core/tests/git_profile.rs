//! A profile's identity and SSH key as seen by real Git (PROF-3, 4).

mod common;

use std::path::Path;

use common::Sandbox;
use gitmamoru_core::git::Git;
use gitmamoru_core::git::config::{self, Scope};
use gitmamoru_core::git::profile::{self, ProfileEnv};
use gitmamoru_core::store::profiles::Profile;

fn work() -> Profile {
    Profile {
        id: 2,
        name: "Work".into(),
        color: 0,
        user_name: Some("Ann \"Work\" Lee".into()),
        user_email: Some("ann@work.example".into()),
        ssh_key: Some("/home/ann/.ssh/work key".into()),
    }
}

/// Git with the sandbox's home but no author in the environment.
fn git(sandbox: &Sandbox, profile: Option<ProfileEnv>) -> Git {
    Git::new(gitmamoru_core::git::detect::locate(None).unwrap())
        .with_env("HOME", sandbox.home())
        .with_env("XDG_CONFIG_HOME", sandbox.home().join(".config"))
        .with_env("GIT_CONFIG_NOSYSTEM", "1")
        .with_profile(profile)
}

fn get(git: &Git, cwd: &Path, key: &str) -> String {
    git.run(cwd, ["config", "--get", key]).map_or_else(|_| String::new(), |o| o.stdout_str().unwrap().trim().to_owned())
}

#[test]
fn a_profile_wins_over_the_user_and_loses_to_the_repository() {
    let sandbox = Sandbox::new();
    let gitconfig = sandbox.home().join(".gitconfig");
    let own = "[user]\n\tname = Ann\n\temail = ann@home.example\n[alias]\n\tst = status\n";
    std::fs::write(&gitconfig, own).unwrap();
    let repo = sandbox.path("repo");
    std::fs::create_dir(&repo).unwrap();
    sandbox.sh(&repo, &["init", "-q"]);

    let dir = sandbox.path("profiles");
    let env = profile::prepare(&work(), &dir, std::slice::from_ref(&gitconfig)).unwrap();
    let profiled = git(&sandbox, Some(env));
    assert_eq!(get(&profiled, &repo, "user.name"), "Ann \"Work\" Lee");
    assert_eq!(get(&profiled, &repo, "user.email"), "ann@work.example");
    assert_eq!(get(&profiled, &repo, "alias.st"), "status", "the user's own settings stay");
    assert!(get(&profiled, &repo, "core.sshCommand").contains("IdentityFile=\"/home/ann/.ssh/work key\""));
    assert_eq!(get(&git(&sandbox, None), &repo, "user.email"), "ann@home.example");

    let entries = config::list(&profiled, &repo).unwrap();
    assert_eq!(config::identity_from(&entries).email.unwrap().scope, "profile");
    assert!(entries.iter().all(|e| e.key != "include.path"));

    // The commit carries the profile's author.
    std::fs::write(repo.join("a"), "a").unwrap();
    profiled.run(&repo, ["add", "a"]).unwrap();
    profiled.run(&repo, ["commit", "-qm", "one"]).unwrap();
    let author =
        |git: &Git| git.run(&repo, ["log", "-1", "--format=%ae"]).unwrap().stdout_str().unwrap().trim().to_owned();
    assert_eq!(author(&profiled), "ann@work.example");

    // The repository's own identity and SSH command win.
    config::set_identity(&profiled, Scope::Local, &repo, "Ann", "ann@repo.example").unwrap();
    sandbox.sh(&repo, &["config", "core.sshCommand", "ssh -i other"]);
    assert_eq!(get(&profiled, &repo, "user.email"), "ann@repo.example");
    assert_eq!(get(&profiled, &repo, "core.sshCommand"), "ssh -i other");
    profiled.run(&repo, ["commit", "--allow-empty", "-qm", "two"]).unwrap();
    assert_eq!(author(&profiled), "ann@repo.example");

    // The global identity stays the user's own, and is edited in their file.
    assert_eq!(config::global_identity(&profiled).unwrap().email.unwrap().value, "ann@home.example");
    config::set_identity(&profiled, Scope::Global, Path::new("/"), "Ann", "new@home.example").unwrap();
    assert!(std::fs::read_to_string(&gitconfig).unwrap().contains("new@home.example"));
    // Other global writes fail instead of landing in the profile's file.
    assert!(profiled.run(&repo, ["config", "--global", "alias.x", "log"]).is_err());
    assert!(!std::fs::read_to_string(dir.join("profile-2.gitconfig")).unwrap().contains("alias"));

    // Without settings of its own a profile leaves Git as it is.
    let plain = Profile { user_name: None, user_email: None, ssh_key: None, ..work() };
    let env = profile::prepare(&plain, &dir, &[gitconfig]).unwrap();
    assert!(env.vars().iter().all(|(key, _)| *key != "GIT_CONFIG_GLOBAL"));
    // A terminal opened before still gets the user's settings through the file.
    let file = std::fs::read_to_string(dir.join("profile-2.gitconfig")).unwrap();
    assert!(file.contains("[include]") && !file.contains("[user]") && !file.contains("sshCommand"));
    let never_set = profile::prepare(&Profile { id: 3, ..plain }, &dir, &[]).unwrap();
    assert_eq!(never_set.vars().len(), 1);
    assert!(!dir.join("profile-3.gitconfig").exists());
}

#[test]
fn ssh_is_offered_the_profile_key_only_once_chosen() {
    // `ssh -G` prints the settings SSH would use, without connecting.
    let sandbox = Sandbox::new();
    let repo = sandbox.path("repo");
    std::fs::create_dir(&repo).unwrap();
    sandbox.sh(&repo, &["init", "-q"]);
    let env = profile::prepare(&work(), &sandbox.path("profiles"), &[]).unwrap();
    let command = get(&git(&sandbox, Some(env)), &repo, "core.sshCommand");
    let output = std::process::Command::new("sh").arg("-c").arg(format!("{command} -F none -G host.example")).output();
    let text = String::from_utf8(output.unwrap().stdout).unwrap();
    let files: Vec<_> = text.lines().filter(|l| l.starts_with("identityfile")).collect();
    assert_eq!(files, ["identityfile /home/ann/.ssh/work key"]);
    assert!(text.contains("identitiesonly yes"));
}
