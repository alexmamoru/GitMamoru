//! Bitbucket's side of accounts: who owns a token (GL-ACC-3..8, PRV-6).

use super::client::BitbucketClient;
use super::types::BbUser;
use crate::providers::accounts::AccountStatus;
use crate::providers::error::ProviderError;
use crate::providers::model::User;

/// The user the e-mail and token belong to (GL-ACC-6).
pub fn current_user(client: &BitbucketClient) -> Result<User, ProviderError> {
    let user: User = client.get::<BbUser>("/user", &[])?.into();
    if user.id.is_empty() {
        return Err(ProviderError::Unexpected("no user id".into()));
    }
    Ok(user)
}

/// How the account is doing. Bitbucket does not report an API token's
/// scopes or expiry; a refused action says which scope is missing.
pub fn status(client: &BitbucketClient) -> Result<AccountStatus, ProviderError> {
    match current_user(client) {
        Ok(user) => Ok(AccountStatus::Connected { user, token: None, missing: Vec::new() }),
        Err(ProviderError::Unauthorized) => Ok(AccountStatus::TokenRefused),
        Err(ProviderError::Network(message)) => Ok(AccountStatus::Unreachable { message }),
        Err(error) => Err(error),
    }
}
