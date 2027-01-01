//! The application without a window (`gitmamoru --bridge`), for an interface
//! shown by another program, such as an editor's plugin. The commands and
//! events are those of the window, one JSON object per line:
//!
//! - in: `{"id": 1, "cmd": "app_info", "args": {}}`
//! - out: `{"ready": "<version>"}` first, then `{"id": 1, "ok": …}` or
//!   `{"id": 1, "err": …}` in any order, and `{"event": "…", "payload": …}`.
//!
//! It ends when its input does, so it never outlives the program it serves.

use std::io::{BufRead, Write};
use std::sync::mpsc;

use gitmamoru_core::app::{EVENT_ASKPASS_CLOSED, EVENT_ASKPASS_REQUEST, EVENT_REPO_CHANGED, EVENT_TASK_UPDATED};
use gitmamoru_core::error::AppError;
use gitmamoru_core::identity::IDENTIFIER;
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponse, InvokeResponseBody};
use tauri::test::{INVOKE_KEY, MockRuntime, mock_builder, mock_context, noop_assets};
use tauri::webview::InvokeRequest;
use tauri::{Listener, WebviewWindow, WebviewWindowBuilder};

use crate::commands::terminal::{EVENT_TERMINAL_EXIT, EVENT_TERMINAL_OUTPUT};

const EVENTS: [&str; 6] = [
    EVENT_TASK_UPDATED,
    EVENT_ASKPASS_REQUEST,
    EVENT_ASKPASS_CLOSED,
    EVENT_REPO_CHANGED,
    EVENT_TERMINAL_OUTPUT,
    EVENT_TERMINAL_EXIT,
];

/// Commands that need a window of their own or would replace this program.
const WINDOW_ONLY: [&str; 8] = [
    "pick_directory",
    "pick_ssh_key",
    "patch_save",
    "patch_files_save",
    "update_download",
    "update_install",
    "app_restart",
    "menu_set",
];

#[derive(Deserialize)]
struct Request {
    id: u64,
    cmd: String,
    #[serde(default)]
    args: Value,
}

/// Writes one line; whole, whichever thread it comes from.
fn send(line: &str) {
    let mut out = std::io::stdout().lock();
    // Without a reader the input ends too, which ends the program.
    let _ = writeln!(out, "{line}").and_then(|()| out.flush());
}

fn answer(window: WebviewWindow<MockRuntime>, cmd: String, args: Value) -> Result<String, Value> {
    let failed = |message: &str| serde_json::to_value(AppError::internal(message)).unwrap_or_default();
    if WINDOW_ONLY.contains(&cmd.as_str()) {
        let error = AppError::new(
            gitmamoru_core::error::ErrorCode::Unsupported,
            "This is only available in the GitMamoru window.",
        );
        return Err(serde_json::to_value(error).unwrap_or_default());
    }
    let request = InvokeRequest {
        cmd,
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: "tauri://localhost".parse().map_err(|_| failed("The bridge has no address."))?,
        body: InvokeBody::Json(if args.is_null() { json!({}) } else { args }),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    };
    let (sender, receiver) = mpsc::channel();
    window.on_message(
        request,
        Box::new(move |_, _, response, _, _| {
            let _ = sender.send(response);
        }),
    );
    match receiver.recv() {
        Ok(InvokeResponse::Ok(InvokeResponseBody::Json(json))) => Ok(json),
        Ok(InvokeResponse::Ok(InvokeResponseBody::Raw(_))) => Err(failed("The answer is not text.")),
        Ok(InvokeResponse::Err(error)) => Err(error.0),
        Err(_) => Err(failed("The command ended without an answer.")),
    }
}

pub fn run() {
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = IDENTIFIER.to_owned();
    let app = mock_builder().invoke_handler(crate::commands()).build(context).expect("failed to start the bridge");
    for event in EVENTS {
        app.listen_any(event, move |event_| {
            // The payload is JSON already.
            send(&format!(r#"{{"event":"{event}","payload":{}}}"#, event_.payload()));
        });
    }
    crate::start_backend(app.handle()).expect("failed to start the bridge");
    let window =
        WebviewWindowBuilder::new(&app, "main", Default::default()).build().expect("failed to start the bridge");
    send(&json!({ "ready": env!("CARGO_PKG_VERSION") }).to_string());

    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let Request { id, cmd, args } = match serde_json::from_str(&line) {
            Ok(request) => request,
            Err(err) => {
                eprintln!("not a request: {err}");
                continue;
            }
        };
        let window = window.clone();
        // Commands wait for Git, the disk or the user: never for one another.
        std::thread::spawn(move || match answer(window, cmd, args) {
            Ok(json) => send(&format!(r#"{{"id":{id},"ok":{json}}}"#)),
            Err(error) => send(&json!({ "id": id, "err": error }).to_string()),
        });
    }
}
