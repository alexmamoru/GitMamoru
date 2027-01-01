//! Changing the message of a commit (COMMIT-3, COMMIT-11).
//!
//! The last commit is amended. An older one and the commits after it are
//! written again with the same files, authors and dates, and the branch moves
//! to the new ones in one step: the working tree and the index are not
//! touched, nothing can conflict, and a failure changes nothing.

use std::collections::HashMap;
use std::path::Path;

use ts_rs::TS;

use super::operations::{is_published, validate_commit};
use super::repository::{current_operation, git_dir};
use super::{Git, GitError, RunOptions, commit_of};

/// What rewording a commit would do, shown before the user confirms.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RewordImpact {
    /// Commits after it on the current branch that are written again;
    /// `None` when it is not on the current branch (cannot be reworded here).
    pub rebased: Option<u32>,
    /// It is already on a remote: pushing afterwards needs force.
    pub published: bool,
}

pub fn reword_impact(git: &Git, root: &Path, oid: &str) -> Result<RewordImpact, GitError> {
    validate_commit(oid)?;
    let published = is_published(git, root, oid)?;
    let ancestor =
        git.run_with(root, ["merge-base", "--is-ancestor", oid, "HEAD"], RunOptions::read().ok_codes(&[0, 1, 128]))?;
    if ancestor.code != 0 {
        return Ok(RewordImpact { rebased: None, published });
    }
    let count = git.run(root, ["rev-list", "--count", "--ancestry-path", &format!("{oid}..HEAD")])?;
    let rebased = count.stdout_str()?.trim().parse().map_err(|_| GitError::Unexpected("rev-list count"))?;
    Ok(RewordImpact { rebased: Some(rebased), published })
}

/// Changes the message of a commit of the current branch. Staged changes are
/// not added to it.
pub fn reword(git: &Git, root: &Path, oid: &str, message: &str) -> Result<(), GitError> {
    validate_commit(oid)?;
    let message = message.trim();
    if message.is_empty() || message.contains('\0') {
        return Err(GitError::InvalidInput("the commit message is empty"));
    }
    if current_operation(git, root)?.is_some() {
        return Err(GitError::InvalidInput("finish the operation in progress first"));
    }
    let head = commit_of(git, root, "HEAD")?;
    let full = commit_of(git, root, oid)?;
    if full == head {
        git.run_with(
            root,
            ["commit", "--amend", "--only", "--allow-empty", "--file=-"],
            RunOptions::write().input(message.as_bytes()),
        )?;
        return Ok(());
    }
    let ancestor =
        git.run_with(root, ["merge-base", "--is-ancestor", &full, &head], RunOptions::read().ok_codes(&[0, 1]))?;
    if ancestor.code != 0 {
        return Err(GitError::InvalidInput("the commit is not on the current branch"));
    }
    let message = checked_by_hook(git, root, message)?;

    let sign = config_bool(git, root, "commit.gpgSign")?;
    let committer = git.run(root, ["var", "GIT_COMMITTER_IDENT"])?;
    let committer = [b"committer ", committer.stdout.trim_ascii_end()].concat();
    // Every commit between it and HEAD, parents before children.
    let after =
        git.run(root, ["rev-list", "--topo-order", "--reverse", "--ancestry-path", &format!("{full}..{head}")])?;
    let mut rewritten = HashMap::new();
    for old in std::iter::once(full.as_str()).chain(after.stdout_str()?.lines()) {
        let mut commit = Commit::read(git, root, old)?;
        if old == full {
            commit.set_message(git, root, old, &message)?;
        }
        commit.replace_parents(&rewritten);
        rewritten.insert(old.to_owned(), commit.write(git, root, &committer, sign)?);
    }

    let new_head = rewritten.get(&head).ok_or(GitError::Unexpected("the rewritten commits do not reach HEAD"))?;
    let mut moves = format!("update HEAD {new_head} {head}\n");
    if config_bool(git, root, "rebase.updateRefs")? {
        // As `git rebase` does then: the branches in between move along.
        let refs =
            git.run(root, ["for-each-ref", "--format=%(objectname) %(refname)%(HEAD)%(worktreepath)", "refs/heads"])?;
        for line in refs.stdout_lossy().lines() {
            // `%(HEAD)` is a space unless checked out here; then a worktree's path.
            let Some((old, name)) = line.split_once(' ') else { continue };
            if let (Some(new), Some(name)) = (rewritten.get(old), name.strip_suffix(' ')) {
                moves.push_str(&format!("update {name} {new} {old}\n"));
            }
        }
    }
    let subject = message.lines().next().unwrap_or_default();
    git.run_with(
        root,
        ["update-ref", "-m", &format!("reword: {subject}"), "--stdin"],
        RunOptions::write().input(moves.as_bytes()),
    )?;
    // Copies the notes of the commits when the settings of Git ask for it.
    let pairs: String = rewritten.iter().map(|(old, new)| format!("{old} {new}\n")).collect();
    let _ = git.run_with(root, ["notes", "copy", "--for-rewrite=rebase"], RunOptions::write().input(pairs.as_bytes()));
    Ok(())
}

fn config_bool(git: &Git, root: &Path, key: &str) -> Result<bool, GitError> {
    let output = git.run_with(root, ["config", "--type=bool", "--get", key], RunOptions::read().ok_codes(&[0, 1]))?;
    Ok(output.stdout.trim_ascii() == b"true")
}

/// The message after the repository's `commit-msg` hook, which may change or
/// refuse it. Run by Git's shell, as Git runs hooks; `git hook run` is newer
/// than the versions supported here.
fn checked_by_hook(git: &Git, root: &Path, message: &str) -> Result<String, GitError> {
    let file = git_dir(git, root)?.join("COMMIT_EDITMSG");
    let failed = |_| GitError::Unexpected("the commit message could not be written");
    std::fs::write(&file, format!("{message}\n")).map_err(failed)?;
    let run = r#"!f() { h=$(git rev-parse --git-path hooks/commit-msg) && { [ ! -x "$h" ] || "$h" "$1"; }; }; f"#;
    git.run_with(
        root,
        ["gitmamoru-commit-msg".as_ref(), file.as_os_str()],
        RunOptions::write().config(&[("alias.gitmamoru-commit-msg", run)]),
    )?;
    let message = std::fs::read_to_string(&file).map_err(failed)?;
    if message.trim().is_empty() {
        return Err(GitError::InvalidInput("the commit message is empty"));
    }
    Ok(message.trim().to_owned())
}

/// A commit as Git stores it: header lines, then the message. Kept as bytes,
/// since names and messages may be in any encoding.
struct Commit {
    headers: Vec<Vec<u8>>,
    message: Vec<u8>,
}

impl Commit {
    fn read(git: &Git, root: &Path, oid: &str) -> Result<Self, GitError> {
        let raw = git.run(root, ["cat-file", "commit", oid])?.stdout;
        let end = raw.windows(2).position(|pair| pair == b"\n\n").unwrap_or(raw.len());
        let mut headers: Vec<Vec<u8>> = Vec::new();
        for line in raw[..end].split(|&byte| byte == b'\n').filter(|line| !line.is_empty()) {
            match headers.last_mut() {
                // A line that begins with a space continues the one before.
                Some(last) if line[0] == b' ' => {
                    last.push(b'\n');
                    last.extend_from_slice(line);
                }
                _ => headers.push(line.to_vec()),
            }
        }
        Ok(Self { headers, message: raw.get(end + 2..).unwrap_or_default().to_vec() })
    }

    /// The header's value, without its name.
    fn header(&self, name: &str) -> Option<&[u8]> {
        self.headers.iter().find_map(|line| line.strip_prefix(name.as_bytes())?.strip_prefix(b" "))
    }

    fn set_message(&mut self, git: &Git, root: &Path, oid: &str, message: &str) -> Result<(), GitError> {
        self.message = format!("{message}\n").into_bytes();
        // The new message is UTF-8, so the name of the author has to be too.
        if self.header("encoding").is_some() {
            let author = git.run(
                root,
                ["log", "-1", "--no-show-signature", "--encoding=UTF-8", "--date=raw", "--format=%an <%ae> %ad", oid],
            )?;
            self.headers.retain(|line| !line.starts_with(b"encoding "));
            for line in self.headers.iter_mut().filter(|line| line.starts_with(b"author ")) {
                *line = [b"author ", author.stdout.trim_ascii_end()].concat();
            }
        }
        Ok(())
    }

    fn replace_parents(&mut self, rewritten: &HashMap<String, String>) {
        for line in &mut self.headers {
            let parent = line.strip_prefix(b"parent ").and_then(|oid| std::str::from_utf8(oid).ok());
            if let Some(new) = parent.and_then(|oid| rewritten.get(oid)) {
                *line = format!("parent {new}").into_bytes();
            }
        }
    }

    /// Stores it with a new committer, and with a new signature when the
    /// settings of Git ask for one. The old signature is not valid any more.
    fn write(&mut self, git: &Git, root: &Path, committer: &[u8], sign: bool) -> Result<String, GitError> {
        self.headers.retain(|line| !line.starts_with(b"gpgsig"));
        for line in self.headers.iter_mut().filter(|line| line.starts_with(b"committer ")) {
            *line = committer.to_vec();
        }
        let output = if sign {
            self.write_signed(git, root)?
        } else {
            let raw = [&self.headers.join(&b'\n'), &b"\n\n"[..], &self.message].concat();
            git.run_with(root, ["hash-object", "-t", "commit", "-w", "--stdin"], RunOptions::write().input(&raw))?
        };
        Ok(output.stdout_str()?.trim().to_owned())
    }

    fn write_signed(&self, git: &Git, root: &Path) -> Result<super::GitOutput, GitError> {
        let unreadable = || GitError::Unexpected("a commit that cannot be signed again");
        let text = |name: &str| std::str::from_utf8(self.header(name).unwrap_or_default()).map_err(|_| unreadable());
        let (name, rest) = text("author")?.split_once('<').ok_or_else(unreadable)?;
        let (email, date) = rest.split_once('>').ok_or_else(unreadable)?;
        let env = [
            ("GIT_AUTHOR_NAME", name.trim().to_owned()),
            ("GIT_AUTHOR_EMAIL", email.to_owned()),
            ("GIT_AUTHOR_DATE", format!("@{}", date.trim())),
        ];
        let mut args = vec!["commit-tree", "-S", text("tree")?];
        for line in &self.headers {
            if let Some(parent) = line.strip_prefix(b"parent ") {
                args.extend(["-p", std::str::from_utf8(parent).map_err(|_| unreadable())?]);
            }
        }
        let encoding = [("i18n.commitEncoding", text("encoding")?)];
        let config = if encoding[0].1.is_empty() { &[("i18n.commitEncoding", "UTF-8")] } else { &encoding };
        git.run_with(root, args, RunOptions::write().env(&env).config(config).input(&self.message))
    }
}
