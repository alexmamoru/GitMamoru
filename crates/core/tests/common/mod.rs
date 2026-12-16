//! Test helpers. Every test works in its own temporary directory with Git
//! isolated from the developer's configuration (REQUIREMENTS TEST-1).

#![allow(dead_code)]

pub mod stand_in;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use gitmamoru_core::git::Git;
use tempfile::TempDir;

pub struct Sandbox {
    pub dir: TempDir,
}

impl Sandbox {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("home")).unwrap();
        Self { dir }
    }

    pub fn path(&self, relative: &str) -> PathBuf {
        self.dir.path().join(relative)
    }

    pub fn home(&self) -> PathBuf {
        self.path("home")
    }

    fn env(&self) -> Vec<(&'static str, PathBuf)> {
        vec![
            ("HOME", self.home()),
            ("XDG_CONFIG_HOME", self.home().join(".config")),
            ("GIT_CONFIG_GLOBAL", self.home().join(".gitconfig")),
            ("GIT_CONFIG_NOSYSTEM", PathBuf::from("1")),
        ]
    }

    /// The application's runner, isolated.
    pub fn git(&self) -> Git {
        let mut git = Git::new(gitmamoru_core::git::detect::locate(None).expect("git is installed"));
        for (key, value) in self.env() {
            git = git.with_env(key, value);
        }
        git.with_env("GIT_AUTHOR_NAME", "Test")
            .with_env("GIT_AUTHOR_EMAIL", "test@example.org")
            .with_env("GIT_COMMITTER_NAME", "Test")
            .with_env("GIT_COMMITTER_EMAIL", "test@example.org")
    }

    /// Runs plain `git` to build fixtures; panics on failure.
    pub fn sh(&self, cwd: &Path, args: &[&str]) -> String {
        self.run(cwd, args, None)
    }

    /// Like `sh`, with author and committer date fixed to `time` (Unix seconds).
    pub fn sh_dated(&self, cwd: &Path, args: &[&str], time: i64) -> String {
        self.run(cwd, args, Some(time))
    }

    fn run(&self, cwd: &Path, args: &[&str], time: Option<i64>) -> String {
        let mut command = Command::new("git");
        if let Some(time) = time {
            let date = format!("@{time} +0000");
            command.env("GIT_AUTHOR_DATE", &date).env("GIT_COMMITTER_DATE", &date);
        }
        command.args(args).current_dir(cwd).env("LC_ALL", "C");
        for (key, value) in self.env() {
            command.env(key, value);
        }
        let output = command
            .env("GIT_AUTHOR_NAME", "Test")
            .env("GIT_AUTHOR_EMAIL", "test@example.org")
            .env("GIT_COMMITTER_NAME", "Test")
            .env("GIT_COMMITTER_EMAIL", "test@example.org")
            .output()
            .unwrap();
        assert!(output.status.success(), "git {args:?} failed: {}", String::from_utf8_lossy(&output.stderr));
        String::from_utf8(output.stdout).unwrap()
    }

    /// A repository with one commit on `main`.
    pub fn repo(&self, name: &str) -> PathBuf {
        let root = self.path(name);
        fs::create_dir_all(&root).unwrap();
        self.sh(&root, &["init", "-q", "-b", "main"]);
        write(&root.join("README.md"), "hello\n");
        self.sh(&root, &["add", "."]);
        self.sh(&root, &["commit", "-q", "-m", "Initial commit"]);
        root
    }
}

pub fn write(path: &Path, content: &str) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(path, content).unwrap();
}
