//! Adding, checking and removing GitLab accounts (GL-ACC-1..8).

use serde::Serialize;
use ts_rs::TS;

use super::client::{GitlabClient, GitlabError, normalize_instance};
use super::types::{GitlabUser, TokenInfo};
use crate::security::secrets::{SecretError, Secrets, Token};
use crate::store::Store;
use crate::store::accounts::{Account, NewAccount, TokenStorage};

/// Scopes the application needs: the whole API (merge requests, issues,
/// pipelines). `read_api` is enough to browse but not to act.
pub const NEEDED_SCOPE: &str = "api";

#[derive(Debug, thiserror::Error)]
pub enum AccountError {
    #[error(transparent)]
    Gitlab(#[from] GitlabError),
    #[error(transparent)]
    Secret(#[from] SecretError),
    #[error(transparent)]
    Store(#[from] crate::store::StoreError),
    #[error("no such account")]
    NoAccount,
    /// A session token is gone after a restart; the user gives it again.
    #[error("the token is not available")]
    NoToken,
}

fn secret_ref(instance: &str, user_id: u64) -> String {
    format!("gitlab:{instance}:{user_id}")
}

/// Asks the instance who owns the token (GL-ACC-3, 4, 6). No storage is
/// touched, so it can run without holding the database.
pub fn verify(instance_url: &str, token: &Token) -> Result<(String, GitlabUser), AccountError> {
    let instance = normalize_instance(instance_url)?;
    let client = GitlabClient::new(&instance, token.clone())?;
    let user: GitlabUser = client.get("/user", &[])?;
    Ok((instance, user))
}

/// Stores a verified account: the token in the Secret Service (or memory),
/// the metadata in the database (GL-ACC-1, GL-SEC-1..3).
pub fn save(
    store: &Store,
    secrets: &Secrets,
    instance: &str,
    user: &GitlabUser,
    token: &Token,
    storage: TokenStorage,
    now: i64,
) -> Result<Account, AccountError> {
    let secret = secret_ref(instance, user.id);
    if let Some(old) = store.list_accounts()?.into_iter().find(|a| a.secret_ref == secret)
        && old.storage != storage
    {
        secrets.delete(&old.secret_ref)?;
    }
    secrets.store(&secret, token, storage)?;
    let user_id = user.id.to_string();
    Ok(store.save_account(
        &NewAccount {
            provider: "gitlab",
            instance_url: instance,
            user_id: &user_id,
            username: &user.username,
            display_name: Some(&user.name),
            avatar_url: user.avatar_url.as_deref(),
            secret_ref: &secret,
            storage,
        },
        now,
    )?)
}

/// The account and its token, for a request made without the database.
pub fn credentials(store: &Store, secrets: &Secrets, id: i64) -> Result<(Account, Token), AccountError> {
    let account = store.account(id)?.ok_or(AccountError::NoAccount)?;
    let token = secrets.get(&account.secret_ref, account.storage)?.ok_or(AccountError::NoToken)?;
    Ok((account, token))
}

/// How an account is doing, for the settings (GL-ACC-7, GL-ACC-8).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase", tag = "state")]
#[ts(export)]
pub enum AccountStatus {
    Connected {
        user: GitlabUser,
        /// Unknown on instances older than GitLab 15.5.
        token: Option<TokenInfo>,
        /// The token lacks the `api` scope: browsing works, actions do not.
        #[serde(rename = "missingScope")]
        missing_scope: bool,
    },
    /// The token was refused: wrong, expired or revoked.
    TokenRefused,
    /// A session token lost with the last restart.
    NoToken,
    /// The instance could not be reached; the message says why.
    Unreachable { message: String },
}

/// Asks GitLab who the token belongs to, and what the token may do.
pub fn status(account: &Account, token: Token) -> Result<AccountStatus, AccountError> {
    let client = GitlabClient::new(&account.instance_url, token)?;
    let user: GitlabUser = match client.get("/user", &[]) {
        Ok(user) => user,
        Err(GitlabError::Unauthorized) => return Ok(AccountStatus::TokenRefused),
        Err(GitlabError::Network(message)) => return Ok(AccountStatus::Unreachable { message }),
        Err(error) => return Err(error.into()),
    };
    let token: Option<TokenInfo> = client.get("/personal_access_tokens/self", &[]).ok();
    let missing_scope = token.as_ref().is_some_and(|t| !t.scopes.iter().any(|s| s == NEEDED_SCOPE));
    Ok(AccountStatus::Connected { user, token, missing_scope })
}

/// Removes the token, then the account (GL-SEC-7).
pub fn remove(store: &Store, secrets: &Secrets, id: i64) -> Result<(), AccountError> {
    if let Some(account) = store.account(id)? {
        secrets.delete(&account.secret_ref)?;
        store.delete_account(id)?;
    }
    Ok(())
}
