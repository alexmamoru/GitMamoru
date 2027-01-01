//! The single error type that crosses the IPC boundary (ARCH-P11).
//!
//! Core modules keep their own error enums. They are converted to [`AppError`]
//! here, so the mapping from internal failures to user-facing codes lives in
//! one place.

use serde::Serialize;
use ts_rs::TS;

use crate::git::{FailureKind, GitError, classify_failure};
use crate::security::redact::redact;
use crate::store::StoreError;

/// Git output attached to an error is cut to this many bytes.
const MAX_DETAIL: usize = 4096;

/// Stable, machine-readable error category. The frontend selects behaviour and
/// the translated message by this code. Codes are added when first used.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ErrorCode {
    Internal,
    InvalidInput,
    Io,
    Database,
    GitNotFound,
    GitUnsupported,
    NotFound,
    NotARepository,
    UnsafeRepository,
    InsideGitDir,
    AlreadyExists,
    GitFailed,
    Cancelled,
    AuthFailed,
    Network,
    IdentityMissing,
    LocalChanges,
    NotMerged,
    Rejected,
    Conflict,
    Diverged,
    TagDiffers,
    NothingToCommit,
    /// A cherry-pick without a commit met conflicts and was taken back.
    PickConflicts,
    /// Unresolved conflicts must be resolved first.
    Unmerged,
    /// The repository changed since the operation to undo or redo.
    Stale,
    /// The branch is checked out in another worktree.
    InOtherWorktree,
    /// The worktree has uncommitted or untracked files.
    WorktreeDirty,
    /// The provider refused: a missing permission or token scope (GL-API-4).
    Forbidden,
    /// The provider asked to slow down (GL-API-3).
    RateLimited,
    /// The provider answered with an error not covered above.
    ProviderFailed,
    /// No Secret Service to keep tokens in (GL-SEC-9).
    SecretsUnavailable,
    /// The account's token is not available (a session token after a restart).
    NoToken,
    /// The provider refused the token: wrong, expired or revoked (GL-API-7).
    TokenRefused,
    /// The provider has no such thing, or the account cannot see it.
    ProviderNotFound,
    /// The provider could not be reached (GL-API-6).
    ProviderUnreachable,
    /// The provider has no such feature (PRV-2).
    Unsupported,
    /// The file chosen as a profile's SSH key is missing or is not a key (PROF-4).
    NotAnSshKey,
    /// The release has no package for this computer (SET-11).
    NoPackage,
    /// A downloaded package is not the released one; it was deleted.
    WrongChecksum,
    /// The user's agent program failed or gave no answer (AIW-1).
    AgentFailed,
}

#[derive(Debug, Clone, Serialize, TS, thiserror::Error)]
#[error("{message}")]
#[ts(export)]
pub struct AppError {
    pub code: ErrorCode,
    /// English fallback message. Must never contain secrets.
    pub message: String,
    /// Technical detail such as Git stderr, already redacted.
    pub detail: Option<String>,
    /// The provider an API error came from, so the message can name it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub provider: Option<crate::providers::ProviderKind>,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self { code, message: message.into(), detail: None, provider: None }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Internal, message)
    }

    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }

    /// Names the provider an API error came from.
    pub fn from_provider(mut self, provider: crate::providers::ProviderKind) -> Self {
        self.provider = Some(provider);
        self
    }
}

impl From<StoreError> for AppError {
    fn from(err: StoreError) -> Self {
        let (code, message) = match &err {
            StoreError::NewerSchema { .. } => {
                (ErrorCode::Database, "The application database was created by a newer version of GitMamoru.")
            }
            StoreError::InvalidSetting(_) => (ErrorCode::InvalidInput, "The setting is not valid."),
            StoreError::NameTaken => (ErrorCode::AlreadyExists, "The name is already used."),
            StoreError::Sqlite(_) => (ErrorCode::Database, "The application database could not be read or written."),
        };
        AppError::new(code, message).with_detail(err.to_string())
    }
}

fn truncate(text: &str) -> &str {
    &text[..text.floor_char_boundary(MAX_DETAIL)]
}

impl From<GitError> for AppError {
    fn from(err: GitError) -> Self {
        use ErrorCode as C;
        let (code, message) = match &err {
            GitError::NotFound(_) => (C::GitNotFound, "The Git executable was not found."),
            GitError::Unsupported { .. } => (C::GitUnsupported, "This version of Git is too old."),
            GitError::Spawn(_) => (C::GitFailed, "Git could not be started."),
            GitError::Cancelled => (C::Cancelled, "The operation was cancelled."),
            GitError::PathNotFound(_) => (C::NotFound, "The folder does not exist."),
            GitError::NotADirectory(_) => (C::InvalidInput, "The path is not a folder."),
            GitError::InsideGitDir => (C::InsideGitDir, "The folder is inside the .git directory of a repository."),
            GitError::AlreadyRepository(_) => (C::AlreadyExists, "The folder is already a Git repository."),
            GitError::DestinationNotEmpty(_) => (C::AlreadyExists, "The destination folder is not empty."),
            GitError::InvalidInput(_) => (C::InvalidInput, "The request was not valid."),
            GitError::NotAnSshKey => (C::NotAnSshKey, "The file is not an SSH key."),
            GitError::Stale(_) => (C::Stale, "The repository changed since the operation."),
            GitError::PickConflicts => (C::PickConflicts, "The commits conflict with the files here."),
            GitError::Unexpected(_) => (C::Internal, "Git returned output that could not be read."),
            GitError::Io(_) => (C::Io, "A file operation failed."),
            GitError::Failed { stderr, .. } => match classify_failure(stderr) {
                FailureKind::NotARepository => (C::NotARepository, "The folder is not a Git repository."),
                FailureKind::UnsafeRepository => {
                    (C::UnsafeRepository, "Git refuses to use a repository owned by another user.")
                }
                FailureKind::Authentication => (C::AuthFailed, "Authentication failed."),
                FailureKind::Network => (C::Network, "The remote could not be reached."),
                FailureKind::IdentityMissing => (C::IdentityMissing, "The author name or email is not set."),
                FailureKind::LocalChanges => (C::LocalChanges, "Uncommitted changes would be overwritten."),
                FailureKind::NotMerged => (C::NotMerged, "The branch is not fully merged."),
                FailureKind::Rejected => (C::Rejected, "The remote has changes that are not here yet."),
                FailureKind::TagDiffers => (C::TagDiffers, "The remote has another tag of this name."),
                FailureKind::NothingToCommit => (C::NothingToCommit, "There is nothing to commit."),
                FailureKind::Diverged => (C::Diverged, "Both branches have moved."),
                FailureKind::Conflict => (C::Conflict, "The operation stopped on conflicts."),
                FailureKind::Unmerged => (C::Unmerged, "Some files still have unresolved conflicts."),
                FailureKind::InOtherWorktree => (C::InOtherWorktree, "The branch is checked out in another worktree."),
                FailureKind::WorktreeDirty => (C::WorktreeDirty, "The worktree has uncommitted or untracked files."),
                FailureKind::Other => (C::GitFailed, "The Git command failed."),
            },
        };
        let detail = match &err {
            GitError::Failed { command, stderr, .. } if !stderr.trim().is_empty() => {
                format!("git {command}: {}", truncate(stderr.trim()))
            }
            other => other.to_string(),
        };
        AppError::new(code, message).with_detail(redact(&detail).into_owned())
    }
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        AppError::new(ErrorCode::Io, "A file operation failed.").with_detail(err.to_string())
    }
}

impl From<crate::providers::error::ProviderError> for AppError {
    fn from(err: crate::providers::error::ProviderError) -> Self {
        use crate::providers::error::ProviderError as P;
        use ErrorCode as C;
        let (code, message) = match &err {
            P::InvalidInput(_) => (C::InvalidInput, "The request was not valid."),
            P::Unsupported => (C::Unsupported, "The provider does not have this feature."),
            P::Unauthorized => (C::TokenRefused, "The provider refused the token: it is wrong, expired or revoked."),
            P::Forbidden(_) => (C::Forbidden, "The provider does not allow this with this account or token."),
            P::NotFound => (C::ProviderNotFound, "The provider did not find it."),
            P::RateLimited(_) => (C::RateLimited, "The provider asked to wait before trying again."),
            P::Network(_) => (C::ProviderUnreachable, "The provider could not be reached."),
            P::Failed { .. } | P::Unexpected(_) => (C::ProviderFailed, "The provider answered with an error."),
        };
        let detail = match &err {
            P::RateLimited(Some(seconds)) => format!("Retry after {seconds} s."),
            other => other.to_string(),
        };
        AppError::new(code, message).with_detail(redact(&detail).into_owned())
    }
}

impl From<crate::updates::UpdateError> for AppError {
    fn from(err: crate::updates::UpdateError) -> Self {
        use crate::updates::UpdateError as U;
        match err {
            U::Provider(e) => AppError::from(e).from_provider(crate::providers::ProviderKind::Github),
            U::Io(e) => e.into(),
            U::NoPackage => AppError::new(ErrorCode::NoPackage, "The release has no package for this computer."),
            U::Checksum => AppError::new(ErrorCode::WrongChecksum, "The downloaded package is damaged."),
        }
    }
}

impl From<crate::security::secrets::SecretError> for AppError {
    fn from(err: crate::security::secrets::SecretError) -> Self {
        use crate::security::secrets::SecretError as S;
        match err {
            S::Unavailable => AppError::new(ErrorCode::SecretsUnavailable, "No Secret Service is available."),
            S::Failed => AppError::new(ErrorCode::Internal, "The token could not be stored or read."),
        }
    }
}

impl From<crate::providers::accounts::AccountError> for AppError {
    fn from(err: crate::providers::accounts::AccountError) -> Self {
        use crate::providers::accounts::AccountError as A;
        match err {
            A::Provider(e) => e.into(),
            A::Secret(e) => e.into(),
            A::Store(e) => e.into(),
            A::NoAccount => AppError::new(ErrorCode::NotFound, "The account does not exist."),
            A::NoToken => AppError::new(ErrorCode::NoToken, "The token of this account is not available."),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialises_with_snake_case_code() {
        let err = AppError::new(ErrorCode::InvalidInput, "bad").with_detail("why");
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(json, serde_json::json!({ "code": "invalid_input", "message": "bad", "detail": "why" }));
    }

    #[test]
    fn git_failures_are_classified_and_redacted() {
        let err: AppError = GitError::Failed {
            command: "clone".into(),
            code: Some(128),
            stderr: "fatal: unable to access 'https://u:secret@h/r/': Could not resolve host: h\n".into(),
        }
        .into();
        assert_eq!(err.code, ErrorCode::Network);
        let detail = err.detail.unwrap();
        assert!(detail.starts_with("git clone: "));
        assert!(!detail.contains("secret"), "{detail}");
    }

    #[test]
    fn long_git_output_is_truncated_on_a_char_boundary() {
        let err: AppError =
            GitError::Failed { command: "x".into(), code: Some(1), stderr: "é".repeat(MAX_DETAIL) }.into();
        assert!(err.detail.unwrap().len() <= MAX_DETAIL + 16);
    }

    #[test]
    fn store_errors_map_to_database_code_and_keep_detail() {
        let err: AppError = StoreError::NewerSchema { found: 9, supported: 1 }.into();
        assert_eq!(err.code, ErrorCode::Database);
        assert!(err.detail.unwrap().contains('9'));
    }
}
