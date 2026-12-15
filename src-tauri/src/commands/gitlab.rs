//! GitLab accounts (GL-ACC-1..8, GL-SEC-1..9). The token arrives once, from
//! the form that adds an account, and is never sent back (GL-SEC-8).

use gitmamoru_core::error::{AppError, ErrorCode};
use gitmamoru_core::providers::gitlab::accounts::{self, AccountStatus};
use gitmamoru_core::security::secrets::Token;
use gitmamoru_core::store::accounts::{Account, TokenStorage};
use tauri::State;

use super::blocking;
use crate::state::AppState;

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(0))
}

fn token(value: String) -> Result<Token, AppError> {
    let value = value.trim().to_owned();
    if value.is_empty() || value.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(AppError::new(ErrorCode::InvalidInput, "The token is not valid."));
    }
    Ok(Token::new(value))
}

#[tauri::command]
pub async fn gitlab_accounts(state: State<'_, AppState>) -> Result<Vec<Account>, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.store()?.list_accounts()?)).await
}

/// Whether tokens can be kept in the Secret Service (GL-SEC-9).
#[tauri::command]
pub async fn gitlab_keyring_available(state: State<'_, AppState>) -> Result<bool, AppError> {
    let state = state.inner().clone();
    blocking(move || Ok(state.secrets.keyring_available())).await
}

/// Adds an account, or gives an existing one a new token: the token is checked
/// against the instance first (GL-ACC-6).
#[tauri::command]
pub async fn gitlab_account_add(
    state: State<'_, AppState>,
    instance_url: String,
    token_value: String,
    session_only: bool,
) -> Result<Account, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let token = token(token_value)?;
        let (instance, user) = accounts::verify(&instance_url, &token)?;
        let storage = if session_only { TokenStorage::Session } else { TokenStorage::Keyring };
        let store = state.store()?;
        Ok(accounts::save(&store, &state.secrets, &instance, &user, &token, storage, now())?)
    })
    .await
}

#[tauri::command]
pub async fn gitlab_account_status(state: State<'_, AppState>, id: i64) -> Result<AccountStatus, AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let found = {
            let store = state.store()?;
            accounts::credentials(&store, &state.secrets, id)
        };
        match found {
            Ok((account, token)) => Ok(accounts::status(&account, token)?),
            Err(accounts::AccountError::NoToken) => Ok(AccountStatus::NoToken),
            Err(error) => Err(error.into()),
        }
    })
    .await
}

/// Disconnects an account: its token is deleted first (GL-SEC-7).
#[tauri::command]
pub async fn gitlab_account_remove(state: State<'_, AppState>, id: i64) -> Result<(), AppError> {
    let state = state.inner().clone();
    blocking(move || {
        let store = state.store()?;
        Ok(accounts::remove(&store, &state.secrets, id)?)
    })
    .await
}
