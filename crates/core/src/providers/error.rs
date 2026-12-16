//! What can go wrong when talking to a provider (GL-API-3..8).

/// An error of a provider request. Messages are the provider's, redacted;
/// a token never appears in them (GL-SEC-5).
#[derive(Debug, thiserror::Error)]
pub enum ProviderError {
    #[error("invalid input: {0}")]
    InvalidInput(&'static str),
    /// The provider has no such feature (PRV-2).
    #[error("not supported by this provider")]
    Unsupported,
    /// 401: the token is wrong, expired or revoked (GL-ACC-8, GL-API-7).
    #[error("the token was refused")]
    Unauthorized,
    /// 403: the token lacks a scope, or the user lacks a permission (GL-API-4).
    #[error("forbidden: {0}")]
    Forbidden(String),
    #[error("not found")]
    NotFound,
    /// Too many requests (GL-API-3); seconds to wait when the provider says.
    #[error("rate limited")]
    RateLimited(Option<u64>),
    /// No connection, DNS, TLS, timeout (GL-API-6).
    #[error("network: {0}")]
    Network(String),
    /// Any other answer; the message is the provider's, redacted.
    #[error("the server answered {status}: {message}")]
    Failed { status: u16, message: String },
    #[error("unexpected answer: {0}")]
    Unexpected(String),
}
