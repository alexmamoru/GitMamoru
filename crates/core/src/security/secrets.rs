//! Provider tokens (GL-SEC-1..9). They live in the desktop's Secret Service
//! (GNOME Keyring, KWallet) under the service name `GitMamoru`, or, when no
//! Secret Service is available and the user agrees, in memory for the session.
//! Never in a file, never in SQLite.

use std::collections::HashMap;

use parking_lot::Mutex;

use crate::store::accounts::TokenStorage;

const SERVICE: &str = "GitMamoru";

/// A token. It has no `Debug`, `Display` or `Serialize`, so it cannot be
/// logged or sent to the frontend by accident (GL-SEC-4, GL-SEC-8).
pub struct Token(String);

impl Token {
    pub fn new(value: String) -> Self {
        Self(value)
    }

    /// The value, for the one place that needs it: the request header.
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl Clone for Token {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

#[derive(Debug, thiserror::Error)]
pub enum SecretError {
    #[error("no Secret Service is available")]
    Unavailable,
    #[error("the token could not be stored or read")]
    Failed,
}

/// The token store: Secret Service items, plus the session-only tokens.
#[derive(Default)]
pub struct Secrets {
    session: Mutex<HashMap<String, Token>>,
}

fn entry(secret_ref: &str) -> Result<keyring::Entry, SecretError> {
    keyring::Entry::new(SERVICE, secret_ref).map_err(map_error)
}

fn map_error(error: keyring::Error) -> SecretError {
    match error {
        keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_) => SecretError::Unavailable,
        _ => SecretError::Failed,
    }
}

impl Secrets {
    /// Whether the Secret Service answers (GL-SEC-9).
    pub fn keyring_available(&self) -> bool {
        match entry("availability-check").and_then(|e| e.get_password().map_err(map_error)) {
            Ok(_) => true,
            Err(SecretError::Failed) => true, // "no such item": the service answered
            Err(SecretError::Unavailable) => false,
        }
    }

    pub fn store(&self, secret_ref: &str, token: &Token, storage: TokenStorage) -> Result<(), SecretError> {
        match storage {
            TokenStorage::Keyring => entry(secret_ref)?.set_password(token.expose()).map_err(map_error),
            TokenStorage::Session => {
                self.session.lock().insert(secret_ref.to_owned(), token.clone());
                Ok(())
            }
        }
    }

    /// The token, or `None` when there is none (a session token after a restart).
    pub fn get(&self, secret_ref: &str, storage: TokenStorage) -> Result<Option<Token>, SecretError> {
        match storage {
            TokenStorage::Session => Ok(self.session.lock().get(secret_ref).cloned()),
            TokenStorage::Keyring => match entry(secret_ref)?.get_password() {
                Ok(value) => Ok(Some(Token::new(value))),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(error) => Err(map_error(error)),
            },
        }
    }

    /// Removes the token wherever it is (GL-SEC-7).
    pub fn delete(&self, secret_ref: &str) -> Result<(), SecretError> {
        self.session.lock().remove(secret_ref);
        match entry(secret_ref)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            // Without a Secret Service there was nothing stored there.
            Err(keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_)) => Ok(()),
            Err(error) => Err(map_error(error)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Uses the real keyring of the user, so only on request: CI runs it on
    /// macOS with `cargo test -- --ignored the_system_keyring`.
    #[test]
    #[ignore = "writes to the system keyring"]
    fn the_system_keyring_keeps_a_token() {
        let secrets = Secrets::default();
        let name = format!("gitmamoru-test:{}", std::process::id());
        assert!(secrets.keyring_available());
        assert!(secrets.get(&name, TokenStorage::Keyring).unwrap().is_none());
        for value in ["first", "second"] {
            secrets.store(&name, &Token::new(value.into()), TokenStorage::Keyring).unwrap();
            assert_eq!(secrets.get(&name, TokenStorage::Keyring).unwrap().unwrap().expose(), value);
        }
        secrets.delete(&name).unwrap();
        assert!(secrets.get(&name, TokenStorage::Keyring).unwrap().is_none());
    }

    #[test]
    fn session_tokens_stay_in_memory_and_go_away() {
        let secrets = Secrets::default();
        secrets.store("gitlab:x:1", &Token::new("glpat-abc".into()), TokenStorage::Session).unwrap();
        let token = secrets.get("gitlab:x:1", TokenStorage::Session).unwrap().unwrap();
        assert_eq!(token.expose(), "glpat-abc");
        secrets.session.lock().remove("gitlab:x:1");
        assert!(secrets.get("gitlab:x:1", TokenStorage::Session).unwrap().is_none());
    }
}
