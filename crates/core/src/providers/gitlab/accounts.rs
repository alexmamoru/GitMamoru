//! GitLab's side of accounts: who owns a token and what it may do
//! (GL-ACC-3..8), and commit authors' pictures.

use super::client::GitlabClient;
use crate::providers::accounts::AccountStatus;
use crate::providers::error::ProviderError;
use crate::providers::model::{TokenInfo, User};

/// The scope the application needs: the whole API (merge requests, issues,
/// pipelines). `read_api` is enough to browse but not to act.
pub const NEEDED_SCOPE: &str = "api";

/// The user the token belongs to (GL-ACC-6).
pub fn current_user(client: &GitlabClient) -> Result<User, ProviderError> {
    client.get("/user", &[])
}

/// How the account is doing: its user, its token and missing scopes.
pub fn status(client: &GitlabClient) -> Result<AccountStatus, ProviderError> {
    let user = match current_user(client) {
        Ok(user) => user,
        Err(ProviderError::Unauthorized) => return Ok(AccountStatus::TokenRefused),
        Err(ProviderError::Network(message)) => return Ok(AccountStatus::Unreachable { message }),
        Err(error) => return Err(error),
    };
    // GitLab 15.5 and later.
    let token: Option<TokenInfo> = client.get("/personal_access_tokens/self", &[]).ok();
    let missing = match &token {
        Some(token) if !token.scopes.iter().any(|s| s == NEEDED_SCOPE) => vec![NEEDED_SCOPE.to_owned()],
        _ => Vec::new(),
    };
    Ok(AccountStatus::Connected { user, token, missing })
}

/// The picture GitLab shows for an e-mail address (its user's avatar, or the
/// instance's default such as Gravatar). `None` when the instance gives none.
pub fn avatar_for_email(client: &GitlabClient, email: &str, size: u32) -> Result<Option<String>, ProviderError> {
    #[derive(serde::Deserialize)]
    struct Answer {
        avatar_url: Option<String>,
    }
    let size = size.clamp(16, 512).to_string();
    let answer: Answer = client.get("/avatar", &[("email", email), ("size", &size)])?;
    Ok(answer.avatar_url.filter(|url| !url.is_empty()))
}
