//! GitHub's side of accounts: who owns a token and what it may do
//! (GL-ACC-3..8, PRV-5).

use super::client::GithubClient;
use super::types::GhUser;
use crate::providers::accounts::AccountStatus;
use crate::providers::error::ProviderError;
use crate::providers::http::header;
use crate::providers::model::{TokenInfo, User};

/// The scopes a classic token needs: repositories, pull requests and issues
/// (`repo`), and Actions (`workflow`). Fine-grained tokens have no scopes;
/// GitHub reports what they lack when an action is refused.
pub const NEEDED_SCOPES: [&str; 2] = ["repo", "workflow"];

/// The user the token belongs to (GL-ACC-6).
pub fn current_user(client: &GithubClient) -> Result<User, ProviderError> {
    Ok(client.get::<GhUser>("/user", &[])?.into())
}

/// How the account is doing: its user, its token's scopes and expiry.
pub fn status(client: &GithubClient) -> Result<AccountStatus, ProviderError> {
    let answer = match client.get_with_headers::<GhUser>("/user", &[]) {
        Ok(answer) => answer,
        Err(ProviderError::Unauthorized) => return Ok(AccountStatus::TokenRefused),
        Err(ProviderError::Network(message)) => return Ok(AccountStatus::Unreachable { message }),
        Err(error) => return Err(error),
    };
    // Classic tokens list their scopes; fine-grained ones do not.
    let scopes: Option<Vec<String>> = header(&answer.headers, "x-oauth-scopes")
        .map(|text| text.split(',').map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned).collect());
    // "2027-01-31 00:00:00 UTC" → "2027-01-31".
    let expires_at = header(&answer.headers, "github-authentication-token-expiration")
        .and_then(|text| text.split_whitespace().next())
        .map(str::to_owned);
    let missing = match &scopes {
        Some(scopes) => NEEDED_SCOPES
            .iter()
            .filter(|needed| !scopes.iter().any(|s| s == *needed))
            .map(|s| (*s).to_owned())
            .collect(),
        None => Vec::new(),
    };
    let token = (scopes.is_some() || expires_at.is_some()).then(|| TokenInfo {
        name: String::new(),
        scopes: scopes.unwrap_or_default(),
        expires_at,
        active: true,
    });
    Ok(AccountStatus::Connected { user: answer.body.into(), token, missing })
}
