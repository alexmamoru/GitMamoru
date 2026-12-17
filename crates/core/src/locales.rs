//! User-supplied interface translations (I18N-2).
//!
//! A translation is a JSON file named after its language tag, for example
//! `de.json` or `pt-BR.json`, placed in the `locales` directory inside the
//! application configuration directory. This module only finds and reads the
//! files; the frontend validates their structure and treats every string as
//! plain text (I18N-5).

use std::fs;
use std::io;
use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

/// Translation files are small; anything larger is not a translation.
const MAX_FILE_SIZE: u64 = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct UserLocaleFile {
    /// Language tag taken from the file name, e.g. `de` or `pt-BR`.
    pub code: String,
    /// Raw file content. Not parsed here.
    pub content: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct UserLocales {
    /// Directory that was searched, for display in the settings screen.
    pub directory: String,
    pub files: Vec<UserLocaleFile>,
    /// Names of `.json` files that were not loaded: bad name, too large or unreadable.
    pub skipped: Vec<String>,
}

/// Accepts `ll`, `lll`, optionally followed by `-RR` / `-Ssss` subtags.
fn is_language_tag(stem: &str) -> bool {
    let mut parts = stem.split('-');
    let primary = parts.next().unwrap_or_default();
    let primary_ok = (2..=3).contains(&primary.len()) && primary.bytes().all(|b| b.is_ascii_lowercase());
    primary_ok && parts.all(|p| (2..=8).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_alphanumeric()))
}

/// Reads every translation file in `dir`. A missing directory is not an error.
pub fn load_user_locales(dir: &Path) -> io::Result<UserLocales> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => Some(entries),
        Err(err) if err.kind() == io::ErrorKind::NotFound => None,
        Err(err) => return Err(err),
    };

    let mut result = UserLocales { directory: dir.to_string_lossy().into_owned(), ..UserLocales::default() };
    for entry in entries.into_iter().flatten() {
        let path = entry?.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let file_name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let code = path.file_stem().and_then(|s| s.to_str()).filter(|s| is_language_tag(s));
        // `metadata` follows symlinks, so a link to a huge or special file is caught here.
        let small_file = fs::metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= MAX_FILE_SIZE);
        match (code, small_file.then(|| fs::read_to_string(&path))) {
            (Some(code), Some(Ok(content))) => {
                result.files.push(UserLocaleFile { code: code.to_owned(), content });
            }
            _ => result.skipped.push(file_name),
        }
    }
    result.files.sort_by(|a, b| a.code.cmp(&b.code));
    result.skipped.sort();
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn language_tags() {
        for ok in ["de", "pt-BR", "zh-Hant", "fil", "sr-Latn-RS"] {
            assert!(is_language_tag(ok), "{ok}");
        }
        for bad in ["", "d", "DE", "english", "de_DE", "de-", "../de", "de-x", "de.backup"] {
            assert!(!is_language_tag(bad), "{bad}");
        }
    }

    #[test]
    fn missing_directory_yields_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let loaded = load_user_locales(&dir.path().join("nope")).unwrap();
        assert!(loaded.files.is_empty() && loaded.skipped.is_empty());
        assert!(loaded.directory.ends_with("nope"));
    }

    #[test]
    fn loads_valid_files_and_reports_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        let write = |name: &str, content: &[u8]| fs::write(dir.path().join(name), content).unwrap();
        write("uk.json", br#"{"a":"b"}"#);
        write("de.json", b"{}");
        write("Not A Tag.json", b"{}");
        write("fr.json", &[0xff, 0xfe, 0x00]); // not UTF-8
        write("es.json", &vec![b' '; MAX_FILE_SIZE as usize + 1]);
        write("notes.txt", b"ignored, not json");
        fs::create_dir(dir.path().join("it.json")).unwrap();

        let loaded = load_user_locales(dir.path()).unwrap();
        let codes: Vec<_> = loaded.files.iter().map(|f| f.code.as_str()).collect();
        assert_eq!(codes, ["de", "uk"]);
        assert_eq!(loaded.files[1].content, r#"{"a":"b"}"#);
        assert_eq!(loaded.skipped, ["Not A Tag.json", "es.json", "fr.json", "it.json"]);
    }
}

/// The system's locale for dates and times, as a BCP 47 tag ("ru-UA"):
/// from `LC_ALL`, `LC_TIME` or `LANG`, as the C library reads them. `None`
/// for the C / POSIX locale or a value that is not a locale name.
pub fn system_date_locale() -> Option<String> {
    let value = ["LC_ALL", "LC_TIME", "LANG"]
        .into_iter()
        .filter_map(|name| std::env::var(name).ok())
        .find(|value| !value.is_empty())
        .or_else(crate::platform::system_locale)?;
    date_locale_tag(&value)
}

fn date_locale_tag(value: &str) -> Option<String> {
    let name = value.split(['.', '@']).next().unwrap_or("");
    if name.is_empty() || name == "C" || name == "POSIX" {
        return None;
    }
    let tag = name.replace('_', "-");
    let valid = tag.len() <= 35
        && tag.split('-').all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric()));
    valid.then_some(tag)
}

#[cfg(test)]
mod date_locale_tests {
    use super::date_locale_tag;

    #[test]
    fn locale_names_become_tags() {
        assert_eq!(date_locale_tag("ru_UA.UTF-8").as_deref(), Some("ru-UA"));
        assert_eq!(date_locale_tag("de_DE@euro").as_deref(), Some("de-DE"));
        assert_eq!(date_locale_tag("en_GB").as_deref(), Some("en-GB"));
        assert_eq!(date_locale_tag("C.UTF-8"), None);
        assert_eq!(date_locale_tag("POSIX"), None);
        assert_eq!(date_locale_tag("../x"), None);
    }
}
