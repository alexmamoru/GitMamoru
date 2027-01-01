//! The only place that starts the `git` executable (EXEC-1..13).
//!
//! Commands are argument vectors, never shell strings. Each run gets a
//! controlled environment, separate stdout and stderr, exit-code checking,
//! optional progress reporting and optional cancellation.

use std::borrow::Cow;
use std::ffi::{OsStr, OsString};
use std::io::{self, BufReader, Read};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, mpsc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use nix::sys::signal::{Signal, killpg};
use nix::unistd::Pid;

use super::GitError;
use super::profile::ProfileEnv;
use super::progress::{Progress, collect_stderr};

/// Variables that would point Git at another repository than the one asked
/// for, e.g. when the application is started from inside a Git hook.
const CLEARED_VARS: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "GIT_PREFIX",
    "LANGUAGE",
];

/// How long a cancelled command gets to clean up before it is killed.
const TERMINATE_GRACE: Duration = Duration::from_secs(5);
const POLL_INTERVAL: Duration = Duration::from_millis(25);
/// The first wait for a command that has closed its output; most are gone by then.
const FIRST_PAUSE: Duration = Duration::from_micros(200);

/// Shared flag that asks a running command to stop.
#[derive(Debug, Clone, Default)]
pub struct CancelToken(Arc<AtomicBool>);

impl CancelToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

/// Whether a command only reads the repository. Reads run with
/// `GIT_OPTIONAL_LOCKS=0`, so they never take the index lock and cannot get
/// in the way of the user's own Git commands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    Read,
    Write,
}

pub struct RunOptions<'a> {
    pub access: Access,
    /// Exit codes that count as success.
    pub ok_codes: &'a [i32],
    /// `-c key=value` pairs placed before the subcommand.
    pub config: &'a [(&'a str, &'a str)],
    pub cancel: Option<&'a CancelToken>,
    pub on_progress: Option<&'a mut dyn FnMut(Progress)>,
    /// Bytes written to the command's stdin (otherwise stdin is empty).
    pub input: Option<&'a [u8]>,
    /// Extra environment, e.g. the askpass variables of remote commands.
    pub env: &'a [(&'a str, String)],
}

impl<'a> RunOptions<'a> {
    pub fn read() -> Self {
        Self {
            access: Access::Read,
            ok_codes: &[0],
            config: &[],
            cancel: None,
            on_progress: None,
            input: None,
            env: &[],
        }
    }

    pub fn env(mut self, env: &'a [(&'a str, String)]) -> Self {
        self.env = env;
        self
    }

    pub fn input(mut self, input: &'a [u8]) -> Self {
        self.input = Some(input);
        self
    }

    pub fn write() -> Self {
        Self { access: Access::Write, ..Self::read() }
    }

    pub fn ok_codes(mut self, codes: &'a [i32]) -> Self {
        self.ok_codes = codes;
        self
    }

    pub fn config(mut self, config: &'a [(&'a str, &'a str)]) -> Self {
        self.config = config;
        self
    }

    pub fn cancel(mut self, token: &'a CancelToken) -> Self {
        self.cancel = Some(token);
        self
    }

    pub fn progress(mut self, on_progress: &'a mut dyn FnMut(Progress)) -> Self {
        self.on_progress = Some(on_progress);
        self
    }
}

#[derive(Debug)]
pub struct GitOutput {
    pub stdout: Vec<u8>,
    /// Messages Git printed on stderr, without progress updates.
    pub stderr: String,
    pub code: i32,
}

impl GitOutput {
    /// Output with texts of commits, which may be in any encoding: what is not
    /// UTF-8 is replaced, so that one old commit does not fail the whole command.
    pub fn stdout_lossy(&self) -> Cow<'_, str> {
        String::from_utf8_lossy(&self.stdout)
    }

    pub fn stdout_str(&self) -> Result<&str, GitError> {
        std::str::from_utf8(&self.stdout).map_err(|_| GitError::Unexpected("output is not valid UTF-8"))
    }
}

/// A configured Git executable.
#[derive(Debug, Clone)]
pub struct Git {
    executable: PathBuf,
    /// `setsid` from util-linux. Starting Git through it detaches Git from any
    /// controlling terminal (so SSH can never block on a terminal prompt) and
    /// makes it the leader of a process group that can be signalled as a whole.
    /// macOS has no such program: there Git only gets a group of its own, which
    /// is enough for an application started without a terminal.
    setsid: Option<PathBuf>,
    env: Vec<(OsString, OsString)>,
    /// Identity and SSH key of the profile the commands run for (PROF-3, 4).
    profile: Option<ProfileEnv>,
}

impl Git {
    pub fn new(executable: impl Into<PathBuf>) -> Self {
        Self { executable: executable.into(), setsid: find_in_path("setsid"), env: Vec::new(), profile: None }
    }

    /// Adds an environment variable to every command. Used by tests to
    /// isolate Git from the developer's configuration.
    pub fn with_env(mut self, key: impl Into<OsString>, value: impl Into<OsString>) -> Self {
        self.env.push((key.into(), value.into()));
        self
    }

    /// Runs commands for a profile, or with the user's own configuration only.
    pub fn with_profile(mut self, profile: Option<ProfileEnv>) -> Self {
        self.profile = profile;
        self
    }

    pub fn profile(&self) -> Option<&ProfileEnv> {
        self.profile.as_ref()
    }

    pub fn executable(&self) -> &Path {
        &self.executable
    }

    /// Runs a read-only command and fails on a non-zero exit code.
    pub fn run<I, S>(&self, cwd: &Path, args: I) -> Result<GitOutput, GitError>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        self.run_with(cwd, args, RunOptions::read())
    }

    pub fn run_with<I, S>(&self, cwd: &Path, args: I, mut options: RunOptions<'_>) -> Result<GitOutput, GitError>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        let args: Vec<OsString> = args.into_iter().map(|arg| arg.as_ref().to_os_string()).collect();
        let subcommand = args.first().map(|a| a.to_string_lossy().into_owned()).unwrap_or_default();
        if !cwd.is_dir() {
            return Err(GitError::PathNotFound(cwd.to_path_buf()));
        }

        let mut child = self.spawn(cwd, &args, options.config, options.access, options.input.is_some(), options.env)?;
        if let (Some(input), Some(mut stdin)) = (options.input, child.stdin.take()) {
            let input = input.to_vec();
            // Written on its own thread so a large input cannot block on a full output pipe.
            thread::spawn(move || {
                use std::io::Write;
                // Git may exit before reading everything; the exit code tells.
                let _ = stdin.write_all(&input);
            });
        }
        let finished = self.supervise(&mut child, &mut options)?;

        if finished.cancelled {
            return Err(GitError::Cancelled);
        }
        match finished.status.code() {
            Some(code) if options.ok_codes.contains(&code) => {
                Ok(GitOutput { stdout: finished.stdout, stderr: finished.stderr, code })
            }
            code => {
                // Some failures are reported on stdout, e.g. "nothing to commit".
                // So are conflicts, also when stderr tells of a fetch before.
                let stdout = String::from_utf8_lossy(&finished.stdout[..finished.stdout.len().min(16 * 1024)]);
                let conflicts: Vec<&str> = stdout.lines().filter(|l| l.starts_with("CONFLICT (")).collect();
                let stderr = if finished.stderr.trim().is_empty() {
                    stdout.into_owned()
                } else if !conflicts.is_empty() {
                    format!("{}\n{}", conflicts.join("\n"), finished.stderr)
                } else {
                    finished.stderr
                };
                Err(GitError::Failed { command: subcommand, code, stderr })
            }
        }
    }

    fn spawn(
        &self,
        cwd: &Path,
        args: &[OsString],
        config: &[(&str, &str)],
        access: Access,
        piped_stdin: bool,
        env: &[(&str, String)],
    ) -> Result<Child, GitError> {
        let mut command = match &self.setsid {
            Some(setsid) => {
                let mut command = Command::new(setsid);
                command.arg(&self.executable);
                command
            }
            None => {
                let mut command = Command::new(&self.executable);
                command.process_group(0);
                command
            }
        };
        for (key, value) in config {
            command.arg("-c").arg(format!("{key}={value}"));
        }
        let stdin = if piped_stdin { Stdio::piped() } else { Stdio::null() };
        command.args(args).current_dir(cwd).stdin(stdin).stdout(Stdio::piped()).stderr(Stdio::piped());
        self.apply_env(&mut command, access);
        for (key, value) in env {
            command.env(key, value);
        }
        command.spawn().map_err(|err| match err.kind() {
            io::ErrorKind::NotFound => GitError::NotFound(self.executable.clone()),
            _ => GitError::Spawn(err),
        })
    }

    /// Starts a read-only command whose output is consumed while it runs,
    /// e.g. a long `git log`. Dropping the stream stops the command.
    pub fn stream<I, S>(&self, cwd: &Path, args: I) -> Result<GitStream, GitError>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        let args: Vec<OsString> = args.into_iter().map(|arg| arg.as_ref().to_os_string()).collect();
        let subcommand = args.first().map(|a| a.to_string_lossy().into_owned()).unwrap_or_default();
        if !cwd.is_dir() {
            return Err(GitError::PathNotFound(cwd.to_path_buf()));
        }
        let mut child = self.spawn(cwd, &args, &[], Access::Read, false, &[])?;
        let stdout = child.stdout.take().ok_or(GitError::Unexpected("stdout is not captured"))?;
        let stderr = child.stderr.take().ok_or(GitError::Unexpected("stderr is not captured"))?;
        let stderr = thread::spawn(move || collect_stderr(stderr, None));
        Ok(GitStream {
            child,
            stdout: BufReader::with_capacity(64 * 1024, stdout),
            stderr: Some(stderr),
            subcommand,
            finished: false,
        })
    }

    fn apply_env(&self, command: &mut Command, access: Access) {
        for var in CLEARED_VARS {
            command.env_remove(var);
        }
        command
            // Never wait for input on a terminal; credential failures are reported instead.
            .env("GIT_TERMINAL_PROMPT", "0")
            // Parsed output and classified error messages must not be translated.
            .env("LC_ALL", "C")
            .env("GIT_PAGER", "cat")
            .env("PAGER", "cat")
            // A command that unexpectedly wants an editor fails instead of hanging.
            .env("GIT_EDITOR", "false")
            // Paths are file names, never patterns: `*.txt` or `:x` mean exactly that file.
            .env("GIT_LITERAL_PATHSPECS", "1");
        if access == Access::Read {
            command.env("GIT_OPTIONAL_LOCKS", "0");
        }
        for (key, value) in &self.env {
            command.env(key, value);
        }
        if let Some(profile) = &self.profile {
            for var in profile.cleared() {
                command.env_remove(var);
            }
            command.envs(profile.vars());
        }
    }

    fn supervise(&self, child: &mut Child, options: &mut RunOptions<'_>) -> Result<Finished, GitError> {
        let mut stdout = child.stdout.take().ok_or(GitError::Unexpected("stdout is not captured"))?;
        let stderr = child.stderr.take().ok_or(GitError::Unexpected("stderr is not captured"))?;
        let stdout_reader = thread::spawn(move || {
            let mut buf = Vec::new();
            stdout.read_to_end(&mut buf).map(|_| buf)
        });
        let (tx, rx) = mpsc::channel();
        let wants_progress = options.on_progress.is_some();
        let stderr_reader = thread::spawn(move || {
            // `tx` lives until Git closes its stderr, which it does when it ends:
            // that wakes the loop below at once.
            let text = collect_stderr(stderr, wants_progress.then(|| tx.clone()));
            drop(tx);
            text
        });

        let mut terminating: Option<Instant> = None;
        let mut killed = false;
        let mut pause = FIRST_PAUSE;
        let status = loop {
            match rx.recv_timeout(POLL_INTERVAL) {
                Ok(update) => {
                    if let Some(callback) = options.on_progress.as_mut() {
                        callback(update);
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    thread::sleep(pause);
                    pause = (pause * 2).min(POLL_INTERVAL);
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
            if let Some(status) = child.try_wait().map_err(GitError::Spawn)? {
                break status;
            }
            let cancelled = options.cancel.is_some_and(CancelToken::is_cancelled);
            match terminating {
                None if cancelled => {
                    // SIGTERM lets Git remove what it created, e.g. a partial clone.
                    self.signal(child, Signal::SIGTERM);
                    terminating = Some(Instant::now());
                }
                Some(since) if !killed && since.elapsed() > TERMINATE_GRACE => {
                    self.signal(child, Signal::SIGKILL);
                    killed = true;
                }
                _ => {}
            }
        };
        if let Some(callback) = options.on_progress.as_mut() {
            rx.try_iter().for_each(callback);
        }

        let stdout = stdout_reader.join().map_err(|_| GitError::Unexpected("stdout reader failed"))??;
        let stderr = stderr_reader.join().map_err(|_| GitError::Unexpected("stderr reader failed"))??;
        Ok(Finished { status, stdout, stderr, cancelled: terminating.is_some() })
    }

    fn signal(&self, child: &Child, signal: Signal) {
        send_signal(child, signal);
    }
}

/// Signals the command and the processes it started: it leads their group.
fn send_signal(child: &Child, signal: Signal) {
    let Ok(raw) = i32::try_from(child.id()) else { return };
    let pid = Pid::from_raw(raw);
    // The process may have exited in the meantime; nothing to do then.
    let _ = killpg(pid, signal);
}

/// Output of a running Git command, read while it runs.
pub struct GitStream {
    child: Child,
    stdout: BufReader<ChildStdout>,
    stderr: Option<JoinHandle<io::Result<String>>>,
    subcommand: String,
    finished: bool,
}

impl GitStream {
    pub fn reader(&mut self) -> &mut BufReader<ChildStdout> {
        &mut self.stdout
    }

    /// Waits for the command after its output was read to the end and
    /// reports a failure exit code.
    pub fn finish(&mut self) -> Result<(), GitError> {
        let status = self.child.wait().map_err(GitError::Spawn)?;
        self.finished = true;
        let stderr = match self.stderr.take() {
            Some(reader) => reader.join().map_err(|_| GitError::Unexpected("stderr reader failed"))??,
            None => String::new(),
        };
        if status.success() {
            Ok(())
        } else {
            Err(GitError::Failed { command: self.subcommand.clone(), code: status.code(), stderr })
        }
    }
}

impl Drop for GitStream {
    fn drop(&mut self) {
        if self.finished {
            return;
        }
        if matches!(self.child.try_wait(), Ok(None)) {
            send_signal(&self.child, Signal::SIGKILL);
        }
        // Reap the process so it does not linger as a zombie.
        let _ = self.child.wait();
    }
}

struct Finished {
    status: ExitStatus,
    stdout: Vec<u8>,
    stderr: String,
    cancelled: bool,
}

/// Looks up an executable by name in `PATH`.
pub fn find_in_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|dir| dir.join(name)).find(|candidate| is_executable(candidate))
}

pub fn is_executable(path: &Path) -> bool {
    path.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}
