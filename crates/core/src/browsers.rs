//! Which browser opens web links: the system default (`xdg-open`), one of the
//! installed browsers (found through their `.desktop` entries), or a command
//! of the user's. On macOS the browsers are the applications that declare
//! themselves for web addresses, and `open` starts them by their identifier.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The setting's storage key; its value is a JSON `BrowserChoice`.
pub const SETTING_KEY: &str = "system.browser";

/// An installed browser.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Browser {
    /// Desktop entry id, e.g. `firefox.desktop`; on macOS the bundle
    /// identifier, e.g. `org.mozilla.firefox`.
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum BrowserChoice {
    /// What the desktop opens links with (`xdg-open`).
    Default,
    /// An installed browser, by desktop entry id.
    App { id: String },
    /// A command; `{url}` is replaced by the address, else it is added at the end.
    Command { command: String },
}

/// Folders with desktop entries, most important first (XDG base directories,
/// plus Flatpak and Snap exports).
fn application_dirs() -> Vec<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let mut dirs: Vec<PathBuf> = Vec::new();
    match std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
        Some(data) => dirs.push(PathBuf::from(data)),
        None => dirs.extend(home.iter().map(|h| h.join(".local/share"))),
    }
    if let Some(h) = &home {
        dirs.push(h.join(".local/share/flatpak/exports/share"));
    }
    let system = std::env::var("XDG_DATA_DIRS")
        .ok()
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "/usr/local/share:/usr/share".to_owned());
    dirs.extend(system.split(':').filter(|d| !d.is_empty()).map(PathBuf::from));
    dirs.push(PathBuf::from("/var/lib/flatpak/exports/share"));
    dirs.push(PathBuf::from("/var/lib/snapd/desktop"));
    let mut seen = HashSet::new();
    dirs.into_iter().map(|d| d.join("applications")).filter(|d| seen.insert(d.clone())).collect()
}

/// The `[Desktop Entry]` group's keys (no localized ones).
fn entry_fields(text: &str) -> Vec<(&str, &str)> {
    let mut fields = Vec::new();
    let mut in_entry = false;
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_entry = line == "[Desktop Entry]";
            continue;
        }
        if !in_entry || line.starts_with('#') {
            continue;
        }
        if let Some((key, value)) = line.split_once('=') {
            fields.push((key.trim(), value.trim()));
        }
    }
    fields
}

fn field<'a>(fields: &[(&'a str, &'a str)], key: &str) -> Option<&'a str> {
    fields.iter().find(|(k, _)| *k == key).map(|(_, v)| *v)
}

/// Desktop entries under `dir`, with their ids (`sub/app.desktop` → `sub-app.desktop`).
fn entries(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut found = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let Ok(read) = std::fs::read_dir(&current) else { continue };
        for item in read.flatten() {
            let path = item.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().is_some_and(|e| e == "desktop")
                && let Ok(relative) = path.strip_prefix(dir)
            {
                let id = relative.to_string_lossy().replace('/', "-");
                found.push((id, path));
            }
        }
    }
    found.sort();
    found
}

/// A browser if the entry opens web addresses and is meant to be shown.
fn browser_from(id: &str, text: &str) -> Option<Browser> {
    let fields = entry_fields(text);
    let shown = field(&fields, "Type") == Some("Application")
        && field(&fields, "NoDisplay") != Some("true")
        && field(&fields, "Hidden") != Some("true")
        && field(&fields, "Exec").is_some();
    let web = field(&fields, "MimeType")
        .is_some_and(|m| m.split(';').any(|t| t == "x-scheme-handler/https" || t == "x-scheme-handler/http"));
    let name = field(&fields, "Name")?;
    (shown && web).then(|| Browser { id: id.to_owned(), name: name.to_owned() })
}

/// The browser an application bundle is, if it opens web addresses.
#[cfg(any(target_os = "macos", test))]
fn browser_from_bundle(app: &Path) -> Option<Browser> {
    let info = plist::Value::from_file(app.join("Contents/Info.plist")).ok()?;
    let info = info.as_dictionary()?;
    let text = |key: &str| info.get(key).and_then(plist::Value::as_string).filter(|v| !v.is_empty());
    let schemes = info.get("CFBundleURLTypes")?.as_array()?.iter().filter_map(|kind| {
        let kind = kind.as_dictionary()?;
        // An alternative handler is for other programs' links, not a browser.
        (kind.get("LSHandlerRank").and_then(plist::Value::as_string) != Some("None")).then_some(())?;
        kind.get("CFBundleURLSchemes")?.as_array()
    });
    let web = schemes.flatten().filter_map(plist::Value::as_string).any(|s| s.eq_ignore_ascii_case("https"));
    let name = text("CFBundleDisplayName")
        .or_else(|| text("CFBundleName"))
        .map_or_else(|| app.file_stem().map(|n| n.to_string_lossy().into_owned()), |name| Some(name.to_owned()))?;
    web.then_some(Browser { id: text("CFBundleIdentifier")?.to_owned(), name })
}

/// The installed browsers, by name.
#[cfg(target_os = "macos")]
pub fn list() -> Vec<Browser> {
    let home = std::env::var_os("HOME").map(|home| Path::new(&home).join("Applications"));
    let dirs = [Some(PathBuf::from("/Applications")), home, Some("/System/Cryptexes/App/System/Applications".into())];
    let mut seen = HashSet::new();
    let mut browsers: Vec<Browser> = dirs
        .into_iter()
        .flatten()
        .filter_map(|dir| std::fs::read_dir(dir).ok())
        .flat_map(|read| read.flatten())
        .map(|item| item.path())
        .filter(|path| path.extension().is_some_and(|e| e == "app"))
        .filter_map(|app| browser_from_bundle(&app))
        .filter(|browser| seen.insert(browser.id.clone()))
        .collect();
    browsers.sort_by_key(|b| b.name.to_lowercase());
    browsers
}

/// The installed browsers, by name. An entry in a more important folder
/// hides one with the same id further on, as on the desktop.
#[cfg(not(target_os = "macos"))]
pub fn list() -> Vec<Browser> {
    let mut seen = HashSet::new();
    let mut browsers = Vec::new();
    for dir in application_dirs() {
        for (id, path) in entries(&dir) {
            if !seen.insert(id.clone()) {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(&path) else { continue };
            browsers.extend(browser_from(&id, &text));
        }
    }
    browsers.sort_by_key(|b| b.name.to_lowercase());
    browsers
}

/// Splits a command line: spaces separate arguments, double or single quotes
/// group them, a backslash escapes the next character.
fn split_words(line: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut current = String::new();
    let mut started = false;
    let mut quote: Option<char> = None;
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some('"') | None, '\\') => {
                if let Some(next) = chars.next() {
                    current.push(next);
                    started = true;
                }
            }
            (Some(_), c) => current.push(c),
            (None, '"' | '\'') => {
                quote = Some(c);
                started = true;
            }
            (None, c) if c.is_whitespace() => {
                if started {
                    words.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            (None, c) => {
                current.push(c);
                started = true;
            }
        }
    }
    if started {
        words.push(current);
    }
    words
}

/// The program and arguments of a desktop entry's `Exec` for `url`: `%u`,
/// `%U`, `%f` and `%F` become the address, other field codes are dropped.
fn exec_command(exec: &str, url: &str) -> Vec<String> {
    let mut placed = false;
    let mut command = Vec::new();
    for word in split_words(exec) {
        if matches!(word.as_str(), "%u" | "%U" | "%f" | "%F") {
            command.push(url.to_owned());
            placed = true;
            continue;
        }
        let mut out = String::new();
        let mut chars = word.chars();
        while let Some(c) = chars.next() {
            if c != '%' {
                out.push(c);
                continue;
            }
            match chars.next() {
                Some('%') => out.push('%'),
                Some('u' | 'U' | 'f' | 'F') => {
                    out.push_str(url);
                    placed = true;
                }
                _ => {}
            }
        }
        if !out.is_empty() {
            command.push(out);
        }
    }
    if !placed {
        command.push(url.to_owned());
    }
    command
}

/// A command of the user's for `url`.
fn custom_command(line: &str, url: &str) -> Vec<String> {
    let mut placed = false;
    let mut command: Vec<String> = split_words(line)
        .into_iter()
        .map(|word| {
            if word.contains("{url}") {
                placed = true;
                word.replace("{url}", url)
            } else {
                word
            }
        })
        .collect();
    if !command.is_empty() && !placed {
        command.push(url.to_owned());
    }
    command
}

fn find_entry(id: &str) -> Option<String> {
    application_dirs()
        .into_iter()
        .flat_map(|dir| entries(&dir))
        .find(|(found, _)| found == id)
        .and_then(|(_, path)| std::fs::read_to_string(path).ok())
}

/// The program and arguments that open `url` with `choice`; `None` for the
/// system default (or a browser no longer installed).
pub fn command_for(choice: &BrowserChoice, url: &str) -> Option<Vec<String>> {
    let command = match choice {
        BrowserChoice::Default => return None,
        BrowserChoice::App { id } if cfg!(target_os = "macos") => {
            vec!["open".to_owned(), "-b".to_owned(), id.clone(), url.to_owned()]
        }
        BrowserChoice::App { id } => {
            let text = find_entry(id)?;
            let fields = entry_fields(&text);
            exec_command(field(&fields, "Exec")?, url)
        }
        BrowserChoice::Command { command } => custom_command(command, url),
    };
    (!command.is_empty()).then_some(command)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundles_that_open_web_addresses_are_browsers() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = |name: &str, body: &str| {
            let app = dir.path().join(name);
            std::fs::create_dir_all(app.join("Contents")).unwrap();
            let text = format!("<?xml version=\"1.0\"?><plist version=\"1.0\"><dict>{body}</dict></plist>");
            std::fs::write(app.join("Contents/Info.plist"), text).unwrap();
            browser_from_bundle(&app)
        };
        let schemes = |list: &str| {
            format!(
                "<key>CFBundleIdentifier</key><string>org.example.web</string><key>CFBundleURLTypes</key>\
                 <array><dict><key>CFBundleURLSchemes</key><array>{list}</array></dict></array>"
            )
        };
        let found = bundle("Web.app", &schemes("<string>http</string><string>https</string>"));
        assert_eq!(found, Some(Browser { id: "org.example.web".into(), name: "Web".into() }));
        assert_eq!(bundle("Mail.app", &schemes("<string>mailto</string>")), None);
        assert_eq!(bundle("Plain.app", "<key>CFBundleIdentifier</key><string>x</string>"), None);
        assert_eq!(browser_from_bundle(&dir.path().join("No.app")), None);
    }

    const FIREFOX: &str = "[Desktop Entry]\nType=Application\nName=Firefox\nName[ru]=Файрфокс\n\
        Exec=firefox %u\nMimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;\n\
        [Desktop Action new-window]\nName=New Window\nExec=firefox --new-window %u\n";

    #[test]
    fn browsers_are_entries_that_open_web_addresses() {
        assert_eq!(
            browser_from("firefox.desktop", FIREFOX),
            Some(Browser { id: "firefox.desktop".into(), name: "Firefox".into() })
        );
        let editor = "[Desktop Entry]\nType=Application\nName=Editor\nExec=edit %f\nMimeType=text/plain;\n";
        assert_eq!(browser_from("edit.desktop", editor), None);
        let hidden = FIREFOX.replace("Type=Application", "Type=Application\nNoDisplay=true");
        assert_eq!(browser_from("firefox.desktop", &hidden), None);
    }

    #[test]
    fn exec_lines_get_the_address() {
        let url = "https://example.org/a?b=1&c=2";
        assert_eq!(exec_command("firefox %u", url), ["firefox", url]);
        assert_eq!(
            exec_command(
                "/usr/bin/flatpak run --branch=stable --command=chromium org.chromium.Chromium @@u %U @@",
                url
            ),
            [
                "/usr/bin/flatpak",
                "run",
                "--branch=stable",
                "--command=chromium",
                "org.chromium.Chromium",
                "@@u",
                url,
                "@@"
            ]
        );
        assert_eq!(exec_command("\"/opt/My Browser/run\" --name=%c %i", url), ["/opt/My Browser/run", "--name=", url]);
        assert_eq!(exec_command("browser --x=100%%", url), ["browser", "--x=100%", url]);
    }

    #[test]
    fn commands_of_the_user() {
        let url = "https://example.org";
        assert_eq!(custom_command("firefox -P work", url), ["firefox", "-P", "work", url]);
        assert_eq!(custom_command("chromium '--app={url}'", url), ["chromium", "--app=https://example.org"]);
        assert!(custom_command("   ", url).is_empty());
        assert_eq!(command_for(&BrowserChoice::Command { command: " ".into() }, url), None);
        assert_eq!(command_for(&BrowserChoice::Default, url), None);
    }

    #[test]
    fn the_choice_is_stored_as_tagged_json() {
        let choice: BrowserChoice = serde_json::from_str(r#"{"kind":"app","id":"firefox.desktop"}"#).unwrap();
        assert_eq!(choice, BrowserChoice::App { id: "firefox.desktop".into() });
        let choice: BrowserChoice = serde_json::from_str(r#"{"kind":"default"}"#).unwrap();
        assert_eq!(choice, BrowserChoice::Default);
    }
}
