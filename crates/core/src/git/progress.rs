//! Progress reported by Git on stderr, e.g. `Receiving objects:  45% (450/1000)`.

use std::io::{self, Read};
use std::sync::mpsc::Sender;

use serde::Serialize;
use ts_rs::TS;

/// Git output kept for error messages is capped; progress updates are not kept.
const MAX_KEPT_STDERR: usize = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Progress {
    /// Git's name for the current phase, e.g. "Receiving objects".
    pub phase: String,
    pub percent: Option<u8>,
}

/// Parses one progress line. Returns `None` for ordinary messages.
pub fn parse_progress(line: &str) -> Option<Progress> {
    let line = line.trim();
    let line = line.strip_prefix("remote:").map_or(line, str::trim_start);
    let (phase, rest) = line.split_once(": ")?;
    let rest = rest.trim_start();
    let is_message = matches!(phase, "fatal" | "error" | "warning" | "hint" | "remote");
    if phase.is_empty() || is_message || !rest.starts_with(|c: char| c.is_ascii_digit()) {
        return None;
    }
    // "Receiving objects:  45% (450/1000), 1.2 MiB" has a percentage.
    if let Some((number, _)) = rest.split_once('%') {
        let percent = number.trim().parse::<u8>().ok().filter(|p| *p <= 100)?;
        return Some(Progress { phase: phase.to_owned(), percent: Some(percent) });
    }
    // "Enumerating objects: 12, done." or "Counting objects: 1234" are counts.
    // Anything else ("lint: 2 problems" from a hook) is a message.
    let count = rest.strip_suffix(", done.").unwrap_or(rest).trim();
    count.bytes().all(|b| b.is_ascii_digit()).then(|| Progress { phase: phase.to_owned(), percent: None })
}

/// Reads Git's stderr to the end. Progress updates are sent to `progress`
/// (when given) and dropped from the returned text, which keeps only the
/// messages useful in an error report.
pub(crate) fn collect_stderr(mut reader: impl Read, progress: Option<Sender<Progress>>) -> io::Result<String> {
    let mut kept = Vec::new();
    let mut line = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        let n = match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        };
        for &byte in &buf[..n] {
            match byte {
                // Git rewrites a progress line in place with '\r'.
                b'\r' => finish_line(&mut line, false, &mut kept, progress.as_ref()),
                b'\n' => finish_line(&mut line, true, &mut kept, progress.as_ref()),
                _ => line.push(byte),
            }
        }
    }
    finish_line(&mut line, true, &mut kept, progress.as_ref());
    Ok(String::from_utf8_lossy(&kept).into_owned())
}

fn finish_line(line: &mut Vec<u8>, complete: bool, kept: &mut Vec<u8>, progress: Option<&Sender<Progress>>) {
    if line.is_empty() {
        return;
    }
    let parsed = parse_progress(&String::from_utf8_lossy(line));
    match parsed {
        Some(update) => {
            if let Some(tx) = progress {
                // The receiver is gone only when the command is over.
                let _ = tx.send(update);
            }
        }
        None if complete && kept.len() < MAX_KEPT_STDERR => {
            kept.extend_from_slice(line);
            kept.push(b'\n');
        }
        None => {}
    }
    line.clear();
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;

    use super::*;

    fn progress(phase: &str, percent: Option<u8>) -> Progress {
        Progress { phase: phase.to_owned(), percent }
    }

    #[test]
    fn parses_progress_lines() {
        assert_eq!(
            parse_progress("Receiving objects:  45% (450/1000), 1.2 MiB | 2.0 MiB/s"),
            Some(progress("Receiving objects", Some(45)))
        );
        assert_eq!(
            parse_progress("remote: Compressing objects: 100% (3/3), done."),
            Some(progress("Compressing objects", Some(100)))
        );
        assert_eq!(parse_progress("Enumerating objects: 12, done."), Some(progress("Enumerating objects", None)));
    }

    #[test]
    fn ignores_messages() {
        for line in [
            "Cloning into 'repo'...",
            "fatal: repository 'x' not found",
            "error: 1 file would be overwritten",
            "remote: HTTP Basic: Access denied",
            "warning: 3 lines",
            "lint: 2 problems",
            "eslint: 12 files, 12x% faster",
            "",
        ] {
            assert_eq!(parse_progress(line), None, "{line}");
        }
    }

    #[test]
    fn collects_messages_and_streams_progress() {
        let input = b"Cloning into 'r'...\nReceiving objects:  10% (1/10)\rReceiving objects:  50% (5/10)\rReceiving objects: 100% (10/10), done.\nfatal: something\n";
        let (tx, rx) = mpsc::channel();
        let kept = collect_stderr(&input[..], Some(tx)).unwrap();
        assert_eq!(kept, "Cloning into 'r'...\nfatal: something\n");
        let percents: Vec<_> = rx.try_iter().map(|p| p.percent).collect();
        assert_eq!(percents, [Some(10), Some(50), Some(100)]);
    }

    #[test]
    fn keeps_a_final_line_without_newline() {
        assert_eq!(collect_stderr(&b"fatal: no newline"[..], None).unwrap(), "fatal: no newline\n");
    }
}
