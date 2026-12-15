//! Embedded terminal (TERM-1..3): a pseudo-terminal running the user's login
//! shell in the repository root, one per repository tab. It runs as the user
//! with the user's environment; no credentials are added to it.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::Arc;

use base64::Engine;
use gitmamoru_core::error::AppError;
use portable_pty::{CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use super::{absolute_path, blocking};
use crate::state::AppState;

pub const EVENT_TERMINAL_OUTPUT: &str = "terminal-output";
pub const EVENT_TERMINAL_EXIT: &str = "terminal-exit";

struct Terminal {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn portable_pty::ChildKiller + Send + Sync>,
}

/// Open terminals by id.
#[derive(Default)]
pub struct Terminals {
    next_id: u32,
    open: HashMap<u32, Terminal>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Output {
    id: u32,
    /// Raw bytes, base64: the shell's output is not always valid UTF-8 at chunk borders.
    data: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Exit {
    id: u32,
    code: Option<u32>,
}

fn failed(what: &str, err: impl std::fmt::Display) -> AppError {
    AppError::internal(what.to_owned()).with_detail(err.to_string())
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.clamp(2, 1000), cols: cols.clamp(2, 1000), pixel_width: 0, pixel_height: 0 }
}

/// The user's login shell: `$SHELL`, else the password database, else `/bin/sh`.
fn login_shell() -> String {
    if let Ok(shell) = std::env::var("SHELL")
        && !shell.is_empty()
    {
        return shell;
    }
    let user = std::env::var("USER").unwrap_or_default();
    std::fs::read_to_string("/etc/passwd")
        .ok()
        .and_then(|passwd| {
            passwd.lines().find_map(|line| {
                let fields: Vec<&str> = line.split(':').collect();
                (fields.first() == Some(&user.as_str())).then(|| fields.get(6).map(|s| (*s).to_owned())).flatten()
            })
        })
        .filter(|shell| !shell.is_empty())
        .unwrap_or_else(|| "/bin/sh".to_owned())
}

/// Starts a terminal in the repository root; returns its id. Output arrives as
/// `terminal-output` events, the end as `terminal-exit`.
#[tauri::command]
pub async fn terminal_open(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    cols: u16,
    rows: u16,
) -> Result<u32, AppError> {
    let terminals = Arc::clone(&state.terminals);
    blocking(move || {
        let root = absolute_path(&path)?;
        let pty = native_pty_system();
        let pair = pty.openpty(size(cols, rows)).map_err(|e| failed("The terminal could not be opened.", e))?;
        let mut command = CommandBuilder::new(login_shell());
        command.arg("-l");
        command.cwd(&root);
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        // The askpass helper of the application is for its own Git commands only.
        for key in
            ["GIT_ASKPASS", "SSH_ASKPASS", "SSH_ASKPASS_REQUIRE", "GITMAMORU_ASKPASS_SOCKET", "GITMAMORU_ASKPASS_TOKEN"]
        {
            command.env_remove(key);
        }
        let mut child = pair.slave.spawn_command(command).map_err(|e| failed("The shell could not be started.", e))?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(|e| failed("The terminal could not be read.", e))?;
        let writer = pair.master.take_writer().map_err(|e| failed("The terminal could not be written.", e))?;
        let killer = child.clone_killer();
        let id = {
            let mut open = terminals.lock();
            open.next_id = open.next_id.wrapping_add(1);
            let id = open.next_id;
            open.open.insert(id, Terminal { master: pair.master, writer, killer });
            id
        };
        let output = app.clone();
        std::thread::spawn(move || {
            let mut buffer = [0u8; 16 * 1024];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let data = base64::engine::general_purpose::STANDARD.encode(&buffer[..n]);
                        let _ = output.emit(EVENT_TERMINAL_OUTPUT, Output { id, data });
                    }
                }
            }
        });
        std::thread::spawn(move || {
            let code = child.wait().ok().map(|status| status.exit_code());
            terminals.lock().open.remove(&id);
            let _ = app.emit(EVENT_TERMINAL_EXIT, Exit { id, code });
        });
        Ok(id)
    })
    .await
}

/// Sends typed or pasted text to the terminal.
#[tauri::command]
pub async fn terminal_write(state: State<'_, AppState>, id: u32, data: String) -> Result<(), AppError> {
    let mut open = state.terminals.lock();
    let terminal = open.open.get_mut(&id).ok_or_else(|| AppError::internal("The terminal has closed."))?;
    terminal.writer.write_all(data.as_bytes()).map_err(|e| failed("The terminal could not be written.", e))?;
    terminal.writer.flush().map_err(|e| failed("The terminal could not be written.", e))?;
    Ok(())
}

#[tauri::command]
pub async fn terminal_resize(state: State<'_, AppState>, id: u32, cols: u16, rows: u16) -> Result<(), AppError> {
    let open = state.terminals.lock();
    if let Some(terminal) = open.open.get(&id) {
        terminal.master.resize(size(cols, rows)).map_err(|e| failed("The terminal could not be resized.", e))?;
    }
    Ok(())
}

/// Ends the shell (with the tab that owns it).
#[tauri::command]
pub async fn terminal_close(state: State<'_, AppState>, id: u32) -> Result<(), AppError> {
    if let Some(mut terminal) = state.terminals.lock().open.remove(&id) {
        let _ = terminal.killer.kill();
    }
    Ok(())
}
