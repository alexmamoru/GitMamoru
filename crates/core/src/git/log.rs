//! Reading commits from `git log` and building its arguments.

use std::io::BufRead;

use serde::Deserialize;
use ts_rs::TS;

use super::GitError;

/// Fields are NUL-terminated; Git adds a newline after each commit.
pub const LOG_FORMAT: &str = "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%cn%x00%ct%x00%s%x00";
const FIELDS: usize = 8;
const MAX_PATTERN_LEN: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogCommit {
    pub oid: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_time: i64,
    pub committer_name: String,
    pub committer_time: i64,
    pub subject: String,
}

/// Reads the next commit, or `None` at the end of the output.
pub fn read_commit(reader: &mut impl BufRead) -> Result<Option<LogCommit>, GitError> {
    let mut fields: Vec<String> = Vec::with_capacity(FIELDS);
    let mut buf = Vec::new();
    while fields.len() < FIELDS {
        buf.clear();
        let n = reader.read_until(0, &mut buf)?;
        if n == 0 || buf.last() != Some(&0) {
            // End of output. Only whitespace may be left between records.
            return if fields.is_empty() && buf.iter().all(u8::is_ascii_whitespace) {
                Ok(None)
            } else {
                Err(GitError::Unexpected("truncated log record"))
            };
        }
        buf.pop();
        let field = if fields.is_empty() { buf.strip_prefix(b"\n").unwrap_or(&buf) } else { &buf };
        fields.push(String::from_utf8_lossy(field).into_owned());
    }
    let mut fields = fields.into_iter();
    let mut next = || fields.next().unwrap_or_default();
    let time = |s: String| s.parse::<i64>().map_err(|_| GitError::Unexpected("log time"));
    let oid = next();
    if oid.is_empty() {
        return Err(GitError::Unexpected("log record without id"));
    }
    Ok(Some(LogCommit {
        oid,
        parents: next().split_whitespace().map(str::to_owned).collect(),
        author_name: next(),
        author_email: next(),
        author_time: time(next())?,
        committer_name: next(),
        committer_time: time(next())?,
        subject: next(),
    }))
}

/// Conditions a commit must meet. All given conditions must hold (GRAPH-13).
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct CommitFilter {
    /// Part of the author name or email, case-insensitive.
    pub author: Option<String>,
    /// Part of the commit message, case-insensitive.
    pub text: Option<String>,
    /// First day, `YYYY-MM-DD`, inclusive.
    pub since: Option<String>,
    /// Last day, `YYYY-MM-DD`, inclusive.
    pub until: Option<String>,
    /// A file or folder the commit changed, relative to the repository root.
    pub path: Option<String>,
    /// Commit type (GRAPH-14): `merge`, `noMerge`, or a Conventional Commits
    /// type such as `feat` or `fix` (the subject's prefix).
    pub kind: Option<String>,
}

fn clean(value: Option<&String>) -> Option<&str> {
    value.map(|v| v.trim()).filter(|v| !v.is_empty())
}

fn pattern(value: &str) -> Result<&str, GitError> {
    if value.chars().count() > MAX_PATTERN_LEN || value.chars().any(char::is_control) {
        return Err(GitError::InvalidInput("invalid filter text"));
    }
    Ok(value)
}

/// `value` as a literal in an extended regular expression.
fn literal(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for c in value.chars() {
        if "\\.^$|?*+()[]{}".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

fn date(value: &str) -> Result<&str, GitError> {
    let b = value.as_bytes();
    let ok = b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
    if ok { Ok(value) } else { Err(GitError::InvalidInput("dates must be YYYY-MM-DD")) }
}

impl CommitFilter {
    pub fn is_empty(&self) -> bool {
        [&self.author, &self.text, &self.since, &self.until, &self.path, &self.kind]
            .iter()
            .all(|v| clean(v.as_ref()).is_none())
    }

    /// The file or folder to filter by, checked to stay inside the repository.
    pub fn pathspec(&self) -> Result<Option<String>, GitError> {
        let Some(path) = clean(self.path.as_ref()) else { return Ok(None) };
        let path = path.trim_matches('/');
        super::staging::validate_path(path)?;
        Ok(Some(path.to_owned()))
    }

    /// `git log` options for this filter. Typed text is matched literally.
    pub fn args(&self) -> Result<Vec<String>, GitError> {
        let mut args = Vec::new();
        let mut greps = 0;
        if let Some(author) = clean(self.author.as_ref()) {
            args.push(format!("--author={}", literal(pattern(author)?)));
        }
        if let Some(text) = clean(self.text.as_ref()) {
            args.push(format!("--grep={}", literal(pattern(text)?)));
            greps += 1;
        }
        match clean(self.kind.as_ref()) {
            None => {}
            Some("merge") => args.push("--merges".into()),
            Some("noMerge") => args.push("--no-merges".into()),
            Some(kind) if (1..=20).contains(&kind.len()) && kind.bytes().all(|b| b.is_ascii_lowercase()) => {
                // "feat: …", "feat(scope): …", "feat!: …" at the start of the subject.
                args.push(format!("--grep=^{kind}(\\([^)]*\\))?!?:"));
                greps += 1;
            }
            Some(_) => return Err(GitError::InvalidInput("invalid commit type")),
        }
        if args.iter().any(|a| a.starts_with("--author=") || a.starts_with("--grep=")) {
            args.push("--extended-regexp".into());
            args.push("--regexp-ignore-case".into());
        }
        if greps > 1 {
            args.push("--all-match".into());
        }
        if let Some(since) = clean(self.since.as_ref()) {
            args.push(format!("--since={} 00:00:00", date(since)?));
        }
        if let Some(until) = clean(self.until.as_ref()) {
            args.push(format!("--until={} 23:59:59", date(until)?));
        }
        Ok(args)
    }
}

/// Accepts the full names of branches, remote branches and tags.
pub fn validate_ref(name: &str) -> Result<&str, GitError> {
    let prefixed = ["refs/heads/", "refs/remotes/", "refs/tags/"].iter().any(|p| name.starts_with(p));
    let bad =
        name.chars().any(|c| c.is_control() || c.is_whitespace() || "~^:?*[\\".contains(c)) || name.contains("..");
    if prefixed && !bad { Ok(name) } else { Err(GitError::InvalidInput("invalid reference name")) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(fields: [&str; 8]) -> String {
        fields.iter().map(|f| format!("{f}\0")).collect::<String>() + "\n"
    }

    #[test]
    fn reads_records_until_the_end() {
        let input = record(["aaa", "p1 p2", "Ann", "ann@x", "100", "Bob", "200", "Merge: ünïcode"])
            + &record(["bbb", "", "Ann", "ann@x", "50", "Ann", "50", ""]);
        let mut reader = input.as_bytes();
        let first = read_commit(&mut reader).unwrap().unwrap();
        assert_eq!(first.parents, ["p1", "p2"]);
        assert_eq!(first.subject, "Merge: ünïcode");
        assert_eq!((first.author_time, first.committer_time), (100, 200));
        let root = read_commit(&mut reader).unwrap().unwrap();
        assert!(root.parents.is_empty());
        assert_eq!(root.subject, "");
        assert_eq!(read_commit(&mut reader).unwrap(), None);
        assert_eq!(read_commit(&mut "".as_bytes()).unwrap(), None);
    }

    #[test]
    fn rejects_truncated_records() {
        assert!(read_commit(&mut "aaa\0p\0Ann\0".as_bytes()).is_err());
        assert!(read_commit(&mut record(["a", "", "n", "e", "x", "n", "1", "s"]).as_bytes()).is_err());
    }

    #[test]
    fn filter_arguments() {
        let filter = CommitFilter {
            author: Some(" ann ".into()),
            text: Some("fix(core): [x]".into()),
            since: Some("2026-01-31".into()),
            kind: Some("feat".into()),
            ..Default::default()
        };
        assert_eq!(
            filter.args().unwrap(),
            [
                "--author=ann",
                "--grep=fix\\(core\\): \\[x\\]",
                "--grep=^feat(\\([^)]*\\))?!?:",
                "--extended-regexp",
                "--regexp-ignore-case",
                "--all-match",
                "--since=2026-01-31 00:00:00"
            ]
        );
        assert_eq!(CommitFilter { kind: Some("merge".into()), ..Default::default() }.args().unwrap(), ["--merges"]);
        assert!(CommitFilter { kind: Some("Feat;".into()), ..Default::default() }.args().is_err());
        assert!(CommitFilter { path: Some("../x".into()), ..Default::default() }.pathspec().is_err());
        assert_eq!(
            CommitFilter { path: Some("src/".into()), ..Default::default() }.pathspec().unwrap().as_deref(),
            Some("src")
        );
        assert!(CommitFilter { author: Some("  ".into()), ..Default::default() }.is_empty());
        assert!(CommitFilter { since: Some("31.01.2026".into()), ..Default::default() }.args().is_err());
        assert!(CommitFilter { text: Some("a\nb".into()), ..Default::default() }.args().is_err());
    }

    #[test]
    fn reference_names() {
        assert!(validate_ref("refs/heads/feature/x").is_ok());
        assert!(validate_ref("refs/remotes/origin/main").is_ok());
        assert!(validate_ref("refs/tags/v1.0").is_ok());
        for bad in ["main", "--all", "refs/heads/a..b", "refs/heads/a b", "refs/stash", "refs/heads/x^"] {
            assert!(validate_ref(bad).is_err(), "{bad}");
        }
    }
}
