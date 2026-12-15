//! Branches, remote branches and tags (GRAPH-2, BR-6).

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

use super::status::Head;
use super::{Git, GitError};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RefKind {
    Local,
    Remote,
    Tag,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RefInfo {
    /// e.g. `refs/heads/main`.
    pub full_name: String,
    /// e.g. `main`, `origin/main`, `v1.0`.
    pub name: String,
    pub kind: RefKind,
    /// The commit the reference points at (annotated tags are peeled).
    pub oid: String,
    /// Remote of a remote branch, e.g. `origin`.
    pub remote: Option<String>,
    /// Upstream of a local branch, e.g. `origin/main`.
    pub upstream: Option<String>,
    pub ahead: Option<u32>,
    pub behind: Option<u32>,
    /// The upstream is configured but no longer exists.
    pub upstream_gone: bool,
    /// The branch checked out in this worktree.
    pub is_head: bool,
}

const FORMAT: &str = "--format=%(refname)%00%(objecttype)%00%(objectname)%00%(*objecttype)%00%(*objectname)%00%(HEAD)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(symref)";

/// Parses `ahead 3, behind 2`, `ahead 1`, `behind 4`, `gone` or nothing.
fn track(value: &str) -> (Option<u32>, Option<u32>, bool) {
    if value == "gone" {
        return (None, None, true);
    }
    let mut ahead = Some(0);
    let mut behind = Some(0);
    for part in value.split(", ").filter(|p| !p.is_empty()) {
        if let Some(n) = part.strip_prefix("ahead ") {
            ahead = n.parse().ok();
        } else if let Some(n) = part.strip_prefix("behind ") {
            behind = n.parse().ok();
        }
    }
    (ahead, behind, false)
}

/// Parses `for-each-ref` output. `remotes` are the configured remote names,
/// used to split `origin/feature/x` into remote and branch.
pub fn parse(output: &str, remotes: &[String]) -> Result<Vec<RefInfo>, GitError> {
    let mut refs = Vec::new();
    for line in output.lines().filter(|l| !l.is_empty()) {
        let fields: Vec<&str> = line.split('\0').collect();
        let [full_name, kind, oid, peeled_kind, peeled_oid, head, upstream, tracking, symref] = fields.as_slice()
        else {
            return Err(GitError::Unexpected("for-each-ref record"));
        };
        if !symref.is_empty() {
            // e.g. refs/remotes/origin/HEAD, an alias of another branch.
            continue;
        }
        let oid = match (*kind, *peeled_kind) {
            ("commit", _) => *oid,
            ("tag", "commit") => *peeled_oid,
            // Tags of trees or blobs are not part of the history.
            _ => continue,
        };
        let (ref_kind, name) = if let Some(name) = full_name.strip_prefix("refs/heads/") {
            (RefKind::Local, name)
        } else if let Some(name) = full_name.strip_prefix("refs/remotes/") {
            (RefKind::Remote, name)
        } else if let Some(name) = full_name.strip_prefix("refs/tags/") {
            (RefKind::Tag, name)
        } else {
            continue;
        };
        let remote = (ref_kind == RefKind::Remote)
            .then(|| {
                remotes
                    .iter()
                    .filter(|r| name.strip_prefix(r.as_str()).is_some_and(|rest| rest.starts_with('/')))
                    .max_by_key(|r| r.len())
                    .cloned()
            })
            .flatten();
        let is_local = ref_kind == RefKind::Local;
        let (ahead, behind, gone) =
            if is_local && !upstream.is_empty() { track(tracking) } else { (None, None, false) };
        refs.push(RefInfo {
            full_name: (*full_name).to_owned(),
            name: name.to_owned(),
            kind: ref_kind,
            oid: oid.to_owned(),
            remote,
            upstream: (is_local && !upstream.is_empty()).then(|| (*upstream).to_owned()),
            ahead,
            behind,
            upstream_gone: gone,
            is_head: *head == "*",
        });
    }
    Ok(refs)
}

pub fn list(git: &Git, root: &Path) -> Result<Vec<RefInfo>, GitError> {
    let remotes: Vec<String> = git.run(root, ["remote"])?.stdout_str()?.lines().map(str::to_owned).collect();
    let output = git.run(root, ["for-each-ref", FORMAT, "refs/heads", "refs/remotes", "refs/tags"])?;
    parse(output.stdout_str()?, &remotes)
}

/// Changes whenever any reference or HEAD moves. The graph reloads when the
/// fingerprint of a refreshed snapshot differs from the one it was drawn with.
pub fn fingerprint(git: &Git, root: &Path, head: &Head) -> Result<String, GitError> {
    let output = git.run(root, ["for-each-ref", "--format=%(objectname) %(refname)"])?;
    let mut hasher = DefaultHasher::new();
    output.stdout.hash(&mut hasher);
    // Dropping a stash other than the newest leaves refs/stash alone; its
    // reflog changes, so the stash list is part of the fingerprint too.
    let stashes =
        git.run_with(root, ["stash", "list", "--format=%H"], super::RunOptions::read().ok_codes(&[0, 1, 128]))?;
    stashes.stdout.hash(&mut hasher);
    head.hash(&mut hasher);
    Ok(format!("{:016x}", hasher.finish()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(fields: [&str; 9]) -> String {
        fields.join("\0") + "\n"
    }

    #[test]
    fn parses_branches_remotes_and_tags() {
        let remotes = vec!["origin".to_owned(), "team/fork".to_owned()];
        let output = [
            line(["refs/heads/main", "commit", "aaa", "", "", "*", "origin/main", "ahead 2, behind 1", ""]),
            line(["refs/heads/topic", "commit", "bbb", "", "", " ", "origin/topic", "gone", ""]),
            line(["refs/heads/local-only", "commit", "ccc", "", "", " ", "", "", ""]),
            line(["refs/remotes/origin/HEAD", "commit", "aaa", "", "", " ", "", "", "refs/remotes/origin/main"]),
            line(["refs/remotes/origin/feature/x", "commit", "ddd", "", "", " ", "", "", ""]),
            line(["refs/remotes/team/fork/main", "commit", "eee", "", "", " ", "", "", ""]),
            line(["refs/tags/v1", "tag", "t01", "commit", "fff", " ", "", "", ""]),
            line(["refs/tags/light", "commit", "ggg", "", "", " ", "", "", ""]),
            line(["refs/tags/tree-tag", "tag", "t02", "tree", "hhh", " ", "", "", ""]),
        ]
        .concat();
        let refs = parse(&output, &remotes).unwrap();
        let names: Vec<_> = refs.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(names, ["main", "topic", "local-only", "origin/feature/x", "team/fork/main", "v1", "light"]);

        let main = &refs[0];
        assert!(main.is_head);
        assert_eq!((main.ahead, main.behind, main.upstream.as_deref()), (Some(2), Some(1), Some("origin/main")));
        assert!(refs[1].upstream_gone);
        assert_eq!((refs[2].upstream.as_deref(), refs[2].ahead), (None, None));
        assert_eq!(refs[3].remote.as_deref(), Some("origin"));
        assert_eq!(refs[4].remote.as_deref(), Some("team/fork"));
        assert_eq!((refs[5].kind, refs[5].oid.as_str()), (RefKind::Tag, "fff"));
    }

    #[test]
    fn tracking_values() {
        assert_eq!(track(""), (Some(0), Some(0), false));
        assert_eq!(track("ahead 3"), (Some(3), Some(0), false));
        assert_eq!(track("behind 4"), (Some(0), Some(4), false));
        assert_eq!(track("gone"), (None, None, true));
    }

    #[test]
    fn rejects_malformed_output() {
        assert!(parse("refs/heads/x\0commit\0aaa\n", &[]).is_err());
    }
}
