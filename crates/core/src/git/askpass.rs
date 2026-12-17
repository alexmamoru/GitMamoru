//! Prompts of Git and SSH answered by the user in the application (REMOTE-8).
//!
//! Remote commands run with `GIT_ASKPASS` and `SSH_ASKPASS` pointing at the
//! GitMamoru executable itself. Started that way, it is a tiny client: it
//! sends the prompt over a Unix socket to the running application and prints
//! the answer. The application shows the prompt and returns what the user
//! typed. Nothing typed there is stored or logged; keeping a credential is
//! left to the user's Git credential helper.

use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Environment variables of the client.
pub const SOCKET_VAR: &str = "GITMAMORU_ASKPASS_SOCKET";
pub const TOKEN_VAR: &str = "GITMAMORU_ASKPASS_TOKEN";

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AskpassRequest {
    pub id: u32,
    /// The question as Git or SSH asked it, e.g. "Password for 'https://user@host': ".
    pub prompt: String,
    /// The answer is secret (password, passphrase, token): hide it while typing.
    pub secret: bool,
    /// The profile the Git command runs for; its accounts may answer.
    #[serde(skip)]
    #[ts(skip)]
    pub profile: Option<i64>,
}

#[derive(Serialize, Deserialize)]
struct Wire {
    token: String,
    prompt: String,
    #[serde(default)]
    profile: Option<i64>,
}

/// Whether an answer to `prompt` should be hidden while typed.
pub fn is_secret(prompt: &str) -> bool {
    let lower = prompt.to_ascii_lowercase();
    !(lower.starts_with("username") || lower.contains("(yes/no") || lower.contains("continue connecting"))
}

/// Environment to give a Git command so its prompts come to the application.
#[derive(Debug, Clone)]
pub struct AskpassEnv {
    pub executable: PathBuf,
    pub socket: PathBuf,
    pub token: String,
}

impl AskpassEnv {
    pub fn vars(&self) -> Vec<(&'static str, String)> {
        let exe = self.executable.to_string_lossy().into_owned();
        vec![
            ("GIT_ASKPASS", exe.clone()),
            ("SSH_ASKPASS", exe),
            // Use the askpass program even without a display, and never the terminal.
            ("SSH_ASKPASS_REQUIRE", "force".to_owned()),
            (SOCKET_VAR, self.socket.to_string_lossy().into_owned()),
            (TOKEN_VAR, self.token.clone()),
        ]
    }
}

/// Listens for prompts and passes them to `ask`, which blocks until the user
/// answered (`Some`) or cancelled (`None`).
pub fn serve(
    runtime_dir: &Path,
    executable: PathBuf,
    ask: impl Fn(AskpassRequest) -> Option<String> + Send + Sync + 'static,
) -> std::io::Result<AskpassEnv> {
    remove_stale_sockets(runtime_dir);
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let socket = runtime_dir.join(format!("gitmamoru-askpass-{}-{nonce}.sock", std::process::id()));
    let _ = std::fs::remove_file(&socket);
    let listener = UnixListener::bind(&socket)?;
    std::fs::set_permissions(&socket, std::fs::Permissions::from_mode(0o600))?;
    let token = format!("{nonce:x}{:x}", std::process::id());
    let expected = token.clone();
    let ask = Arc::new(ask);
    let next_id = Arc::new(std::sync::atomic::AtomicU32::new(1));
    thread::Builder::new().name("askpass".into()).spawn(move || {
        for stream in listener.incoming().flatten() {
            let ask = Arc::clone(&ask);
            let expected = expected.clone();
            let id = next_id.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            thread::spawn(move || {
                let _ = handle(stream, &expected, id, ask.as_ref());
            });
        }
    })?;
    Ok(AskpassEnv { executable, socket, token })
}

/// Removes sockets left behind by instances that are no longer running.
fn remove_stale_sockets(runtime_dir: &Path) {
    let Ok(entries) = std::fs::read_dir(runtime_dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(rest) = name.to_str().and_then(|n| n.strip_prefix("gitmamoru-askpass-")) else { continue };
        let Some(pid) = rest.split('-').next() else { continue };
        if !Path::new("/proc").join(pid).exists() {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

fn handle(
    stream: UnixStream,
    expected: &str,
    id: u32,
    ask: &(impl Fn(AskpassRequest) -> Option<String> + ?Sized),
) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut stream = stream;
    let Ok(wire) = serde_json::from_str::<Wire>(&line) else { return Ok(()) };
    if wire.token != expected {
        return Ok(());
    }
    let answer =
        ask(AskpassRequest { id, secret: is_secret(&wire.prompt), prompt: wire.prompt, profile: wire.profile });
    let reply = serde_json::to_string(&answer).unwrap_or_else(|_| "null".into());
    stream.write_all(reply.as_bytes())?;
    stream.write_all(b"\n")
}

/// The client side, run when the executable is started as an askpass
/// program. Returns the process exit code.
pub fn client(prompt: &str) -> i32 {
    let (Some(socket), Some(token)) = (std::env::var_os(SOCKET_VAR), std::env::var(TOKEN_VAR).ok()) else {
        return 1;
    };
    let profile = std::env::var(super::profile::PROFILE_VAR).ok().and_then(|id| id.parse().ok());
    client_with(Path::new(&socket), token, prompt, profile)
}

fn client_with(socket: &Path, token: String, prompt: &str, profile: Option<i64>) -> i32 {
    let run = || -> std::io::Result<Option<String>> {
        let mut stream = UnixStream::connect(socket)?;
        let request = serde_json::to_string(&Wire { token, prompt: prompt.to_owned(), profile })?;
        stream.write_all(request.as_bytes())?;
        stream.write_all(b"\n")?;
        let mut line = String::new();
        BufReader::new(stream).read_line(&mut line)?;
        Ok(serde_json::from_str::<Option<String>>(&line).unwrap_or(None))
    };
    match run() {
        Ok(Some(answer)) => {
            println!("{answer}");
            0
        }
        // Cancelled or unreachable: the command fails with an authentication error.
        _ => 1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_prompts() {
        assert!(is_secret("Password for 'https://u@h': "));
        assert!(is_secret("Enter passphrase for key '/home/u/.ssh/id_ed25519': "));
        assert!(!is_secret("Username for 'https://h': "));
        assert!(!is_secret("Are you sure you want to continue connecting (yes/no/[fingerprint])? "));
    }

    #[test]
    fn round_trip_through_the_socket() {
        let dir = tempfile::tempdir().unwrap();
        let env = serve(dir.path(), PathBuf::from("/bin/true"), |request| {
            (request.prompt.contains("Password") && request.profile == Some(2)).then(|| "s3cret".to_owned())
        })
        .unwrap();
        let ask = |prompt: &str| client_with(&env.socket, env.token.clone(), prompt, Some(2));
        assert_eq!(ask("Password for 'https://h': "), 0);
        assert_eq!(ask("Username for 'https://h': "), 1, "a cancelled prompt fails");
        assert_eq!(client_with(&env.socket, "wrong".into(), "Password: ", Some(2)), 1, "the token is checked");
    }
}
