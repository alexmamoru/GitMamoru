//! Where the systems the application runs on differ (MAC-1). Everything else
//! is the same code on Linux and macOS.

use std::io::Read;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;

/// Opens a file, a folder or an address with the program the desktop uses for it.
pub const OPEN: &str = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };

/// The user's private folder for sockets and state that end with the process.
/// macOS gives each user their own temporary folder.
pub fn runtime_dir() -> PathBuf {
    std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from).unwrap_or_else(std::env::temp_dir)
}

/// The user's login shell: `$SHELL`, else the one the system knows of.
pub fn login_shell() -> String {
    if let Some(shell) = std::env::var("SHELL").ok().filter(|s| !s.is_empty()) {
        return shell;
    }
    let fallback = if cfg!(target_os = "macos") { "/bin/zsh" } else { "/bin/sh" };
    let user = std::env::var("USER").unwrap_or_default();
    std::fs::read_to_string("/etc/passwd")
        .ok()
        .and_then(|passwd| {
            let line = passwd.lines().find(|line| line.split(':').next() == Some(user.as_str()))?;
            line.split(':').nth(6).map(str::to_owned)
        })
        .filter(|shell| !shell.is_empty())
        .unwrap_or_else(|| fallback.to_owned())
}

/// How long the login shell may take to start.
const SHELL_TIMEOUT: Duration = Duration::from_secs(5);

/// The `PATH` the user has in a terminal. An application started from the
/// macOS desktop gets only the system's folders, without Homebrew and what
/// the shell's own files add, so Git, its hooks and agents would not be found.
pub fn shell_path(shell: &str) -> Option<String> {
    // Not a letter next to `$PATH`, which would become part of the name.
    const MARK: &str = "@@GITMAMORU@@";
    // Interactive too: zsh users set PATH in `.zshrc`. What those files print
    // is told apart by the marks.
    let mut child = Command::new(shell)
        .args(["-l", "-i", "-c", &format!("printf '%s' \"{MARK}$PATH{MARK}\"")])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .env("TERM", "dumb")
        // Stopping it must not reach this process, nor leave its children.
        .process_group(0)
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut text = Vec::new();
        let _ = stdout.read_to_end(&mut text);
        let _ = tx.send(text);
    });
    let text = rx.recv_timeout(SHELL_TIMEOUT).ok();
    if let Ok(pid) = i32::try_from(child.id()) {
        let _ = nix::sys::signal::killpg(nix::unistd::Pid::from_raw(pid), nix::sys::signal::Signal::SIGKILL);
    }
    let _ = child.wait();
    let text = String::from_utf8(text?).ok()?;
    let path = text.split(MARK).nth(1)?;
    path.contains('/').then(|| path.to_owned())
}

/// The region chosen in the macOS settings, e.g. `uk_UA`: applications started
/// from the desktop get no `LANG` there.
pub fn system_locale() -> Option<String> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let output = Command::new("/usr/bin/defaults").args(["read", "-g", "AppleLocale"]).output().ok()?;
    let text = String::from_utf8(output.stdout).ok()?;
    // `uk_UA@calendar=gregorian`, `zh-Hans_CN`
    let name = text.trim().split('@').next()?.to_owned();
    (!name.is_empty()).then_some(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_path_comes_from_the_shell_whatever_it_prints() {
        let dir = tempfile::tempdir().unwrap();
        let shell = dir.path().join("shell");
        let script = |body: &str| {
            use std::os::unix::fs::PermissionsExt;
            std::fs::write(&shell, format!("#!/bin/sh\n{body}\n")).unwrap();
            std::fs::set_permissions(&shell, std::fs::Permissions::from_mode(0o755)).unwrap();
        };
        // `$4` is the command after `-l -i -c`.
        script("echo Welcome; PATH=/opt/tools/bin:$PATH; eval \"$4\"; echo bye");
        let path = shell_path(shell.to_str().unwrap()).unwrap();
        assert!(path.starts_with("/opt/tools/bin:/"), "{path}");
        script("exit 1");
        assert_eq!(shell_path(shell.to_str().unwrap()), None);
        assert_eq!(shell_path("/no/such/shell"), None);
    }
}
