//! Operations that combine history (MERGE-1, MERGE-2, COMMIT-5..7): merge,
//! rebase, cherry-pick, revert and reset, and continuing, skipping or
//! aborting one that stopped on conflicts (CONF-6, CONF-9).
//!
//! Nothing here forces anything: Git refuses to overwrite local changes, and
//! the UI confirms destructive steps (hard reset, abort) before calling.

use std::path::Path;

use serde::Deserialize;
use ts_rs::TS;

use super::repository::{Operation, current_operation, git_dir};
use super::{FailureKind, Git, GitError, RunOptions, is_object_id, is_revision, rev_parse};

/// A branch, tag or commit to merge or rebase onto.
fn validate_target(target: &str) -> Result<(), GitError> {
    if target != "HEAD" && is_revision(target) {
        Ok(())
    } else {
        Err(GitError::InvalidInput("invalid branch or commit"))
    }
}

pub(super) fn validate_commit(oid: &str) -> Result<(), GitError> {
    if is_object_id(oid) { Ok(()) } else { Err(GitError::InvalidInput("invalid commit id")) }
}

/// How a merge may record its result.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum MergeMode {
    /// Move the branch when possible, otherwise create a merge commit.
    FastForward,
    /// Always create a merge commit.
    NoFastForward,
    /// Refuse unless the branch can simply move forward.
    FastForwardOnly,
    /// Put the changes in the index without committing.
    Squash,
}

/// Whether Git could not put the automatically stashed local changes back:
/// they stay in the stash list ("Applying autostash resulted in conflicts").
pub(super) fn autostash_kept(stderr: &str) -> bool {
    stderr.to_ascii_lowercase().contains("autostash resulted in conflicts")
}

/// Merges `target` into the current branch (MERGE-1). Conflicts leave the
/// merge in progress (Git's `CONFLICT` message becomes `ErrorCode::Conflict`).
/// Returns `true` when the local changes could not be restored and were kept
/// in a stash.
pub fn merge(git: &Git, root: &Path, target: &str, mode: MergeMode) -> Result<bool, GitError> {
    validate_target(target)?;
    let flag = match mode {
        MergeMode::FastForward => "--ff",
        MergeMode::NoFastForward => "--no-ff",
        MergeMode::FastForwardOnly => "--ff-only",
        MergeMode::Squash => "--squash",
    };
    // The target is passed as a full ref, so name it the way Git would for
    // `git merge topic`, not "Merge branch 'refs/heads/topic'".
    let message = merge_message(git, root, target)?;
    let output = git.run_with(
        root,
        // Local changes are stashed before and restored after, as the reference
        // does ("Auto stash before merge"); Git keeps the stash if they conflict.
        ["merge", flag, "--autostash", "--no-edit", "--message", &message, "--end-of-options", target],
        RunOptions::write().config(MESSAGE_CONFIG),
    )?;
    Ok(autostash_kept(&output.stderr))
}

/// Git's default merge message for a target given as a full ref or commit id.
fn merge_message(git: &Git, root: &Path, target: &str) -> Result<String, GitError> {
    let what = if let Some(name) = target.strip_prefix("refs/heads/") {
        format!("branch '{name}'")
    } else if let Some(name) = target.strip_prefix("refs/remotes/") {
        format!("remote-tracking branch '{name}'")
    } else if let Some(name) = target.strip_prefix("refs/tags/") {
        format!("tag '{name}'")
    } else {
        format!("commit '{target}'")
    };
    let head =
        git.run_with(root, ["symbolic-ref", "--quiet", "--short", "HEAD"], RunOptions::read().ok_codes(&[0, 1]))?;
    let current = head.stdout_str()?.trim().to_owned();
    // Like Git, the destination is left out for the usual default branches.
    Ok(if current.is_empty() || current == "main" || current == "master" {
        format!("Merge {what}")
    } else {
        format!("Merge {what} into {current}")
    })
}

/// The comment character Git is given when it writes or cleans up a commit
/// message (`core.commentChar`). Git's own `#` would make it drop every line
/// that starts with one, such as a task number ("#1234 - fix"), and refuse
/// the commit as empty; no real message line starts with this control
/// character.
pub(crate) const COMMENT_CHAR: char = '\u{1}';
pub(crate) const MESSAGE_CONFIG: &[(&str, &str)] = &[("core.commentChar", "\u{1}")];

/// The comment character of a message Git prepared: the application's when it
/// started the operation, else Git's `#`, unless that would leave no message
/// at all (the operation was started elsewhere and the message starts with `#`).
fn comment_char(text: &str) -> char {
    if text.lines().any(|line| line.starts_with(COMMENT_CHAR)) {
        return COMMENT_CHAR;
    }
    if text.lines().any(|line| !line.starts_with('#') && !line.trim().is_empty()) { '#' } else { COMMENT_CHAR }
}

/// A message written with Git's `#` comments that is kept with another comment
/// character: without the list of conflicted files Git appends to it
/// ("# Conflicts:" and one "#\t<path>" line per file).
fn without_conflict_list(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let Some(start) = lines.iter().rposition(|line| *line == "# Conflicts:") else { return text.to_owned() };
    if !lines[start + 1..].iter().all(|line| line.starts_with('#')) {
        return text.to_owned();
    }
    let mut message = lines[..start].join("\n").trim_end().to_owned();
    message.push('\n');
    message
}

/// The message files of the operation in progress, the rebase one first.
fn message_files(git: &Git, root: &Path) -> Result<Vec<std::path::PathBuf>, GitError> {
    let git_dir = git_dir(git, root)?;
    Ok(vec![git_dir.join("rebase-merge/message"), git_dir.join("MERGE_MSG")])
}

/// Replays the current branch on top of `onto` (MERGE-2, not interactive).
/// Returns `true` like [`merge`] when local changes stayed in a stash.
pub fn rebase(git: &Git, root: &Path, onto: &str) -> Result<bool, GitError> {
    validate_target(onto)?;
    let output = git.run_with(
        root,
        ["rebase", "--autostash", "--end-of-options", onto],
        RunOptions::write().config(MESSAGE_CONFIG),
    )?;
    Ok(autostash_kept(&output.stderr))
}

/// Where a pending automatic stash is remembered while an operation waits on
/// conflicts, so Continue or Abort can put the changes back.
fn autostash_marker(git: &Git, root: &Path) -> Result<std::path::PathBuf, GitError> {
    Ok(git_dir(git, root)?.join("gitmamoru-autostash"))
}

/// Puts automatically stashed changes back. `true` when they could not be
/// applied cleanly: the stash is kept and the conflicts are in the files.
fn restore_autostash(git: &Git, root: &Path, oid: &str) -> Result<bool, GitError> {
    let marker = autostash_marker(git, root)?;
    // Staged changes come back staged; when Git cannot do that (the index
    // conflicts), they come back unstaged rather than not at all.
    let kept = super::stash::pop(git, root, oid, true).is_err() && super::stash::pop(git, root, oid, false).is_err();
    if marker.exists() {
        std::fs::remove_file(marker)?;
    }
    Ok(kept)
}

/// Runs `operation` with uncommitted changes to tracked files stashed first
/// and put back afterwards, as `--autostash` does for merge and rebase (which
/// cherry-pick and revert lack). Untracked files are left alone. When the
/// operation stops on conflicts the stash waits for Continue or Abort.
/// `operation` is told whether there were changes. Returns whether they could
/// not be put back cleanly.
fn with_autostash(
    git: &Git,
    root: &Path,
    message: &str,
    operation: impl FnOnce(bool) -> Result<(), GitError>,
) -> Result<bool, GitError> {
    let status = git.run(root, ["status", "--porcelain", "--untracked-files=no"])?;
    if status.stdout_str()?.trim().is_empty() {
        operation(false)?;
        return Ok(false);
    }
    let before = rev_parse(git, root, "refs/stash")?;
    git.run_with(root, ["stash", "push", "--quiet", "--message", message], RunOptions::write())?;
    let latest = rev_parse(git, root, "refs/stash")?;
    let Some(oid) = latest.filter(|latest| before.as_ref() != Some(latest)) else {
        // Git had nothing to stash, e.g. only a submodule at another commit:
        // the latest stash, if any, is the user's own.
        operation(false)?;
        return Ok(false);
    };
    match operation(true) {
        Ok(()) => restore_autostash(git, root, &oid),
        Err(error) => {
            if current_operation(git, root)?.is_some() {
                std::fs::write(autostash_marker(git, root)?, &oid)?;
            } else {
                restore_autostash(git, root, &oid)?;
            }
            Err(error)
        }
    }
}

/// After an operation finished or was aborted: puts back the changes stashed
/// before it, if any. `true` when they could not be applied cleanly.
fn finish_autostash(git: &Git, root: &Path) -> Result<bool, GitError> {
    let marker = autostash_marker(git, root)?;
    if current_operation(git, root)?.is_some() || !marker.exists() {
        return Ok(false);
    }
    let oid = std::fs::read_to_string(&marker)?.trim().to_owned();
    if !is_object_id(&oid) {
        std::fs::remove_file(marker)?;
        return Ok(false);
    }
    restore_autostash(git, root, &oid)
}

fn short(oid: &str) -> &str {
    oid.get(..7).unwrap_or(oid)
}

/// Applies one commit on the current branch (COMMIT-5). A merge commit is
/// applied relative to its first parent. Local changes are stashed and put
/// back; returns `true` when they could not be put back cleanly.
pub fn cherry_pick(git: &Git, root: &Path, oid: &str, merge_commit: bool, commit: bool) -> Result<bool, GitError> {
    validate_commit(oid)?;
    let mut args = vec!["cherry-pick"];
    if merge_commit {
        args.extend(["-m", "1"]);
    }
    if !commit {
        args.push("--no-commit");
    }
    args.extend(["--end-of-options", oid]);
    let message = format!("Auto stash before cherry-pick of {}", short(oid));
    with_autostash(git, root, &message, |stashed| pick(git, root, &args, commit, stashed))
}

/// Runs `git cherry-pick`; without a commit, the picked changes are then
/// taken out of the index, so they show as unstaged changes (as in the
/// reference's "No" to "commit the cherry picked changes?"). Local changes
/// are stashed around it, so the index holds the picked changes only.
///
/// Git can stop in a state with nothing to continue: on a conflict without a
/// commit, or when a file is in the way of a later commit. Everything goes
/// back to the start then, except that the conflicts of a single commit stay
/// in the files when there were no local changes to put back (`stashed`).
fn pick(git: &Git, root: &Path, args: &[&str], commit: bool, stashed: bool) -> Result<(), GitError> {
    if let Err(error) = git.run_with(root, args, RunOptions::write().config(MESSAGE_CONFIG)) {
        if current_operation(git, root)?.is_some() {
            return Err(error);
        }
        let conflict = error.failure_kind() == Some(FailureKind::Conflict);
        if git_dir(git, root)?.join("sequencer").exists() {
            git.run_with(root, ["cherry-pick", "--abort"], RunOptions::write())?;
        } else if conflict && stashed {
            git.run_with(root, ["reset", "--quiet", "--merge"], RunOptions::write())?;
        } else {
            return Err(error);
        }
        return Err(if conflict { GitError::PickConflicts } else { error });
    }
    if !commit {
        git.run_with(root, ["reset", "-q"], RunOptions::write())?;
    }
    Ok(())
}

/// Applies several commits, oldest first, in one `git cherry-pick`; local
/// changes are stashed and put back as for one commit. A stop on conflicts
/// waits for Continue, Skip or Abort like any cherry-pick. Without `commit`
/// their changes are left in the working tree, unstaged.
pub fn cherry_pick_many(git: &Git, root: &Path, oids: &[String], commit: bool) -> Result<bool, GitError> {
    if oids.is_empty() {
        return Err(GitError::InvalidInput("no commits given"));
    }
    for oid in oids {
        validate_commit(oid)?;
    }
    let mut args: Vec<&str> = vec!["cherry-pick"];
    if !commit {
        args.push("--no-commit");
    }
    args.push("--end-of-options");
    args.extend(oids.iter().map(String::as_str));
    let message = format!("Auto stash before cherry-pick of {} commits", oids.len());
    with_autostash(git, root, &message, |stashed| pick(git, root, &args, commit, stashed))
}

/// Adds a commit that undoes `oid` (COMMIT-6), with Git's default message.
/// Local changes are stashed and put back, as for cherry-pick.
pub fn revert(git: &Git, root: &Path, oid: &str, merge_commit: bool) -> Result<bool, GitError> {
    validate_commit(oid)?;
    let mut args = vec!["revert", "--no-edit"];
    if merge_commit {
        args.extend(["-m", "1"]);
    }
    args.extend(["--end-of-options", oid]);
    let message = format!("Auto stash before revert of {}", short(oid));
    with_autostash(git, root, &message, |_| {
        git.run_with(root, args, RunOptions::write().config(MESSAGE_CONFIG)).map(|_| ())
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ResetMode {
    /// Move the branch only; changes stay staged.
    Soft,
    /// Move the branch and the index; changes stay in the working tree.
    Mixed,
    /// Move everything; uncommitted changes are lost (COMMIT-9: confirmed first).
    Hard,
}

/// Moves the current branch to `oid` (COMMIT-7).
pub fn reset(git: &Git, root: &Path, oid: &str, mode: ResetMode) -> Result<(), GitError> {
    validate_commit(oid)?;
    let flag = match mode {
        ResetMode::Soft => "--soft",
        ResetMode::Mixed => "--mixed",
        ResetMode::Hard => "--hard",
    };
    // `oid` is checked to be hex, so it cannot be read as an option; `reset`
    // does not accept `--end-of-options` before a commit with some modes.
    git.run_with(root, ["reset", flag, oid, "--"], RunOptions::write())?;
    Ok(())
}

/// What to do with an operation that stopped (CONF-6).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Step {
    Continue,
    /// Leave out the current commit (rebase, cherry-pick, revert).
    Skip,
    /// Go back to the state before the operation; confirmed in the UI.
    Abort,
}

/// Continues, skips or aborts the operation in progress, whichever it is,
/// including one started outside the application (CONF-9).
pub fn step(git: &Git, root: &Path, step: Step) -> Result<bool, GitError> {
    let operation = current_operation(git, root)?.ok_or(GitError::InvalidInput("no operation is in progress"))?;
    let command = match operation {
        Operation::Merge => "merge",
        Operation::Rebase { .. } => "rebase",
        Operation::CherryPick => "cherry-pick",
        Operation::Revert => "revert",
        Operation::ApplyMailbox => "am",
        Operation::Bisect => return Err(GitError::InvalidInput("bisect is not handled here")),
    };
    let flag = match step {
        Step::Continue => "--continue",
        Step::Skip if command == "merge" => return Err(GitError::InvalidInput("a merge cannot skip")),
        Step::Skip => "--skip",
        Step::Abort => "--abort",
    };
    // Continuing writes a commit with the message Git prepared; accept it as
    // is instead of opening an editor, with the comment lines it was written with.
    let env = [("GIT_EDITOR", "true".to_owned())];
    let mut options = RunOptions::write().env(&env);
    if step == Step::Continue {
        for file in message_files(git, root)? {
            let Ok(text) = std::fs::read_to_string(&file) else { continue };
            if comment_char(&text) == COMMENT_CHAR {
                options = options.config(MESSAGE_CONFIG);
                // Started elsewhere with `#` comments, which would now stay.
                if !text.lines().any(|line| line.starts_with(COMMENT_CHAR)) {
                    std::fs::write(&file, without_conflict_list(&text))?;
                }
            }
        }
    }
    git.run_with(root, [command, flag], options)?;
    finish_autostash(git, root)
}

/// A patch of one commit in mailbox format (`git format-patch`), ready to be
/// applied with `git am` (COMMIT-13).
pub fn format_patch(git: &Git, root: &Path, oid: &str) -> Result<Vec<u8>, GitError> {
    validate_commit(oid)?;
    let output = git.run_with(root, ["format-patch", "-1", "--stdout", "--no-signature", oid], RunOptions::read())?;
    Ok(output.stdout)
}

/// The commit message Git prepared for the operation in progress (`MERGE_MSG`,
/// or the message of the commit a rebase stopped at), without comment lines.
/// `None` when there is none.
pub fn prepared_message(git: &Git, root: &Path) -> Result<Option<String>, GitError> {
    let mut files = message_files(git, root)?;
    files.reverse();
    for file in files {
        let Ok(text) = std::fs::read_to_string(&file) else { continue };
        let comment = comment_char(&text);
        let text = if comment == COMMENT_CHAR { without_conflict_list(&text) } else { text };
        let message: Vec<&str> = text.lines().filter(|line| !line.starts_with(comment)).collect();
        let message = message.join("\n").trim().to_owned();
        if !message.is_empty() {
            return Ok(Some(message));
        }
    }
    Ok(None)
}

/// Whether a commit is already on a remote-tracking branch: rewriting it then
/// needs a force push, which the UI says before rewording.
pub fn is_published(git: &Git, root: &Path, oid: &str) -> Result<bool, GitError> {
    validate_commit(oid)?;
    let output =
        git.run_with(root, ["branch", "--remotes", "--contains", oid, "--format=%(refname)"], RunOptions::read())?;
    Ok(!output.stdout_str()?.trim().is_empty())
}

/// Deletes the untracked `*.orig` backups merge tools leave behind (SET-5f).
/// Tracked and ignored files are never touched (`git clean` without `-x`).
/// Returns the files removed.
pub fn remove_orig_files(git: &Git, root: &Path) -> Result<Vec<String>, GitError> {
    // A glob pathspec; literal pathspecs are turned off for this one command.
    let env = [("GIT_LITERAL_PATHSPECS", "0".to_owned())];
    let output = git.run_with(root, ["clean", "-f", "--", ":(glob)**/*.orig"], RunOptions::write().env(&env))?;
    Ok(output.stdout_str()?.lines().filter_map(|line| line.strip_prefix("Removing ")).map(str::to_owned).collect())
}

/// A patch of uncommitted changes in some files: the staged ones, or the
/// unstaged ones with untracked files as new files. Applies with `git apply`.
pub fn files_patch(git: &Git, root: &Path, files: &[String], staged: bool) -> Result<Vec<u8>, GitError> {
    use super::staging::validate_path;
    if files.is_empty() {
        return Err(GitError::InvalidInput("no files given"));
    }
    for file in files {
        validate_path(file)?;
    }
    let mut args = vec!["diff".to_owned(), "--binary".to_owned()];
    if staged {
        args.push("--cached".into());
    }
    args.push("--".into());
    args.extend(files.iter().cloned());
    let mut patch = git.run_with(root, args, RunOptions::read())?.stdout;
    if !staged {
        // Untracked files are not in `git diff`; add each one as a new file.
        let listed = git.run_with(
            root,
            ["ls-files", "--others", "--exclude-standard", "-z", "--"]
                .into_iter()
                .map(str::to_owned)
                .chain(files.iter().cloned())
                .collect::<Vec<_>>(),
            RunOptions::read(),
        )?;
        for file in listed.stdout.split(|b| *b == 0).filter(|f| !f.is_empty()) {
            let file = String::from_utf8_lossy(file).into_owned();
            let diff = git.run_with(
                root,
                ["diff", "--no-index", "--binary", "--", "/dev/null", &file],
                RunOptions::read().ok_codes(&[0, 1]),
            )?;
            patch.extend(diff.stdout);
        }
    }
    if patch.is_empty() {
        return Err(GitError::InvalidInput("the files have no changes"));
    }
    Ok(patch)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_comment_character_of_a_prepared_message() {
        assert_eq!(comment_char("fix\n# Conflicts:\n#\ta.txt\n"), '#');
        assert_eq!(comment_char("#12 - fix\n\u{1} Conflicts:\n"), COMMENT_CHAR);
        // Only `#` lines: Git's comments would leave nothing, so keep them.
        assert_eq!(comment_char("#12 - fix\n\n# Conflicts:\n#\ta.txt\n"), COMMENT_CHAR);
    }

    #[test]
    fn the_conflict_list_of_newer_git_is_left_out() {
        assert_eq!(without_conflict_list("#12 - fix\n\n# Conflicts:\n#\ta.txt\n#\tb.txt\n"), "#12 - fix\n");
        assert_eq!(without_conflict_list("#12 - fix\n#13 - more\n"), "#12 - fix\n#13 - more\n");
        // Not at the end: part of the message.
        assert_eq!(without_conflict_list("# Conflicts:\nreal text\n"), "# Conflicts:\nreal text\n");
    }
}
