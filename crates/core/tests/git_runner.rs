mod common;

use std::thread;
use std::time::{Duration, Instant};

use common::Sandbox;
use gitmamoru_core::git::{CancelToken, GitError, RunOptions, detect};

#[test]
fn runs_commands_and_reports_failures_with_stderr() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let out = git.run(sandbox.dir.path(), ["--version"]).unwrap();
    assert!(out.stdout_str().unwrap().starts_with("git version"));

    let err = git.run(sandbox.dir.path(), ["rev-parse", "HEAD"]).unwrap_err();
    match err {
        GitError::Failed { command, code, stderr } => {
            assert_eq!(command, "rev-parse");
            assert_eq!(code, Some(128));
            assert!(stderr.contains("not a git repository"), "{stderr}");
        }
        other => panic!("unexpected {other:?}"),
    }
}

#[test]
fn accepts_listed_exit_codes() {
    let sandbox = Sandbox::new();
    let repo = sandbox.repo("r");
    let out =
        sandbox.git().run_with(&repo, ["config", "--get", "no.such"], RunOptions::read().ok_codes(&[0, 1])).unwrap();
    assert_eq!(out.code, 1);
}

#[test]
fn missing_working_directory_and_executable() {
    let sandbox = Sandbox::new();
    let err = sandbox.git().run(&sandbox.path("nope"), ["status"]).unwrap_err();
    assert!(matches!(err, GitError::PathNotFound(_)));

    let missing = gitmamoru_core::git::Git::new(sandbox.path("no-git"));
    let err = missing.run(sandbox.dir.path(), ["--version"]).unwrap_err();
    // Through setsid the missing executable shows up as a failed command.
    assert!(matches!(err, GitError::NotFound(_) | GitError::Failed { .. }), "{err:?}");
    assert!(matches!(detect::locate(Some(&sandbox.path("no-git"))), Err(GitError::NotFound(_))));
}

#[test]
fn cancellation_stops_the_command_and_its_children() {
    let sandbox = Sandbox::new();
    let git = sandbox.git();
    let cancel = CancelToken::new();
    let canceller = cancel.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(300));
        canceller.cancel();
    });
    let started = Instant::now();
    // A shell alias runs a child process, like remote helpers during a clone.
    let options = RunOptions::write().config(&[("alias.wait", "!sleep 30")]).cancel(&cancel);
    let err = git.run_with(sandbox.dir.path(), ["wait"], options).unwrap_err();
    assert!(matches!(err, GitError::Cancelled), "{err:?}");
    assert!(started.elapsed() < Duration::from_secs(8), "took {:?}", started.elapsed());
}

#[test]
fn environment_is_controlled() {
    let sandbox = Sandbox::new();
    let repo = sandbox.repo("r");
    // A GIT_DIR inherited from the parent process must not redirect the runner.
    let git = sandbox.git();
    let out = git.run_with(&repo, ["config", "--get", "alias.env"], RunOptions::read().ok_codes(&[0, 1])).unwrap();
    assert_eq!(out.code, 1);
    let options = RunOptions::read()
        .config(&[("alias.env", "!printf '%s|%s|%s' \"$GIT_TERMINAL_PROMPT\" \"$LC_ALL\" \"$GIT_OPTIONAL_LOCKS\"")]);
    let out = git.run_with(&repo, ["env"], options).unwrap();
    assert_eq!(out.stdout_str().unwrap(), "0|C|0");
}

#[test]
fn detects_the_installed_git() {
    let sandbox = Sandbox::new();
    let info = detect::inspect(&sandbox.git()).unwrap();
    assert!(detect::parse_version(&format!("git version {}", info.version)).unwrap() >= detect::MIN_VERSION);
}
