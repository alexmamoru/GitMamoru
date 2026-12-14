//! The single error type that crosses the IPC boundary (ARCH-P11).
//!
//! Core modules keep their own error enums. They are converted to [`AppError`]
//! here, so the mapping from internal failures to user-facing codes lives in
//! one place.

use serde::Serialize;
use ts_rs::TS;

use crate::store::StoreError;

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
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
        }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Internal, message)
    }

    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }
}

impl From<StoreError> for AppError {
    fn from(err: StoreError) -> Self {
        let (code, message) = match &err {
            StoreError::NewerSchema { .. } => (
                ErrorCode::Database,
                "The application database was created by a newer version of GitMamoru.",
            ),
            StoreError::InvalidSetting(_) => (ErrorCode::InvalidInput, "The setting is not valid."),
            StoreError::Sqlite(_) => (
                ErrorCode::Database,
                "The application database could not be read or written.",
            ),
        };
        AppError::new(code, message).with_detail(err.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        AppError::new(ErrorCode::Io, "A file operation failed.").with_detail(err.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialises_with_snake_case_code() {
        let err = AppError::new(ErrorCode::InvalidInput, "bad").with_detail("why");
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "code": "invalid_input", "message": "bad", "detail": "why" })
        );
    }

    #[test]
    fn store_errors_map_to_database_code_and_keep_detail() {
        let err: AppError = StoreError::NewerSchema {
            found: 9,
            supported: 1,
        }
        .into();
        assert_eq!(err.code, ErrorCode::Database);
        assert!(err.detail.unwrap().contains('9'));
    }
}
