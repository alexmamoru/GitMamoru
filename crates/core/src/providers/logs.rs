//! CI job logs, cleaned for reading: colours, progress redraws and
//! GitLab's section markers removed, long logs cut to their end (GL-CI-3).

/// Job logs longer than this keep their end only, where failures show.
pub const MAX_LOG_BYTES: usize = 2 * 1024 * 1024;

/// Removes ANSI escapes, GitLab's `section_start:…`/`section_end:…` markers
/// and carriage-return overwrites from a job log; keeps its last
/// `MAX_LOG_BYTES`.
pub fn clean_log(raw: &str) -> String {
    let tail = if raw.len() > MAX_LOG_BYTES {
        let mut start = raw.len() - MAX_LOG_BYTES;
        while !raw.is_char_boundary(start) {
            start += 1;
        }
        &raw[start..]
    } else {
        raw
    };
    let mut out = String::with_capacity(tail.len());
    for line in tail.split('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        // A progress line rewritten in place: what was shown last.
        let shown = line.rsplit('\r').next().unwrap_or(line);
        let text = strip_ansi(shown);
        let text = strip_sections(&text);
        out.push_str(&text);
        out.push('\n');
    }
    out.truncate(out.trim_end().len());
    out
}

fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                // Parameters, then one final letter.
                for next in chars.by_ref() {
                    if next.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

/// `section_start:1700000000:build_script[collapsed=true]` and
/// `section_end:…` markers, which GitLab puts before a line's text.
fn strip_sections(text: &str) -> String {
    let mut rest = text;
    loop {
        let Some(at) = rest.find("section_start:").or_else(|| rest.find("section_end:")) else {
            return rest.to_owned();
        };
        let after = &rest[at..];
        // The marker ends at the first whitespace (or the end).
        let end = after.find(char::is_whitespace).unwrap_or(after.len());
        let before = &rest[..at];
        let remaining = &after[end..];
        if before.trim().is_empty() {
            rest = remaining.trim_start_matches(' ');
        } else {
            return format!("{before}{}", strip_sections(remaining));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn logs_lose_colours_sections_and_progress() {
        let raw = "\u{1b}[0KRunning with gitlab-runner\r\n\
                   section_start:1700000000:prepare_script\r\u{1b}[0K\u{1b}[0K\u{1b}[36;1mPreparing\u{1b}[0;m\n\
                   Downloading 10%\rDownloading 50%\rDownloading 100%\n\
                   section_end:1700000001:prepare_script\r\u{1b}[0K\n\
                   \u{1b}[32;1mJob succeeded\u{1b}[0;m\n";
        assert_eq!(clean_log(raw), "Running with gitlab-runner\nPreparing\nDownloading 100%\n\nJob succeeded");
    }

    #[test]
    fn long_logs_keep_their_end() {
        let raw = format!("{}\nthe end", "x".repeat(MAX_LOG_BYTES + 100));
        let cleaned = clean_log(&raw);
        assert!(cleaned.ends_with("the end"));
        assert!(cleaned.len() <= MAX_LOG_BYTES);
    }
}
