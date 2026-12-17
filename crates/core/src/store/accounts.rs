//! Provider accounts (GL-ACC-1..7). Only metadata and the name of the secret
//! are stored; the token itself is in the Secret Service (GL-SEC-3).

use rusqlite::Row;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{Store, StoreError};
use crate::providers::ProviderKind;

/// Where an account's token is kept (GL-SEC-9).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TokenStorage {
    /// The desktop's Secret Service (GNOME Keyring, KWallet).
    Keyring,
    /// Memory only, until the application closes.
    Session,
}

impl TokenStorage {
    fn as_str(self) -> &'static str {
        match self {
            Self::Keyring => "keyring",
            Self::Session => "session",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Account {
    #[ts(type = "number")]
    pub id: i64,
    pub provider: ProviderKind,
    /// The server's web address without a trailing slash: `https://gitlab.com`,
    /// a self-hosted instance, `https://github.com`, `https://bitbucket.org`.
    pub instance_url: String,
    pub user_id: String,
    pub username: String,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
    /// The name the API signs in with, where the token alone is not enough
    /// (Bitbucket: the Atlassian e-mail).
    pub login: Option<String>,
    pub storage: TokenStorage,
    /// Never sent to the frontend as anything but this name; not the token.
    #[serde(skip)]
    #[ts(skip)]
    pub secret_ref: String,
}

/// The data of an account to add.
#[derive(Clone, Copy)]
pub struct NewAccount<'a> {
    pub provider: ProviderKind,
    pub instance_url: &'a str,
    pub user_id: &'a str,
    pub username: &'a str,
    pub display_name: Option<&'a str>,
    pub avatar_url: Option<&'a str>,
    pub login: Option<&'a str>,
    pub secret_ref: &'a str,
    pub storage: TokenStorage,
}

const COLUMNS: &str =
    "id, provider, instance_url, user_id, username, display_name, avatar_url, storage, secret_ref, login";

fn account(row: &Row<'_>) -> rusqlite::Result<Account> {
    let storage: String = row.get(7)?;
    let provider: String = row.get(1)?;
    let provider = ProviderKind::parse(&provider).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(1, rusqlite::types::Type::Text, format!("provider {provider}").into())
    })?;
    Ok(Account {
        id: row.get(0)?,
        provider,
        instance_url: row.get(2)?,
        user_id: row.get(3)?,
        username: row.get(4)?,
        display_name: row.get(5)?,
        avatar_url: row.get(6)?,
        storage: if storage == "session" { TokenStorage::Session } else { TokenStorage::Keyring },
        secret_ref: row.get(8)?,
        login: row.get(9)?,
    })
}

impl Store {
    /// The accounts a profile uses.
    pub fn list_accounts(&self, profile: i64) -> Result<Vec<Account>, StoreError> {
        let sql = format!(
            "SELECT {COLUMNS} FROM provider_accounts
             WHERE id IN (SELECT account_id FROM profile_accounts WHERE profile_id = ?1)
             ORDER BY instance_url, username"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        Ok(stmt.query_map([profile], account)?.collect::<Result<_, _>>()?)
    }

    /// The account of every profile that keeps its token under `secret_ref`.
    pub fn account_by_secret(&self, secret_ref: &str) -> Result<Option<Account>, StoreError> {
        use rusqlite::OptionalExtension;
        let sql = format!("SELECT {COLUMNS} FROM provider_accounts WHERE secret_ref = ?1");
        Ok(self.conn.query_row(&sql, [secret_ref], account).optional()?)
    }

    /// Accounts no profile uses any more.
    pub fn unused_accounts(&self) -> Result<Vec<Account>, StoreError> {
        let sql = format!(
            "SELECT {COLUMNS} FROM provider_accounts
             WHERE id NOT IN (SELECT account_id FROM profile_accounts)"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        Ok(stmt.query_map([], account)?.collect::<Result<_, _>>()?)
    }

    pub fn account(&self, id: i64) -> Result<Option<Account>, StoreError> {
        use rusqlite::OptionalExtension;
        let sql = format!("SELECT {COLUMNS} FROM provider_accounts WHERE id = ?1");
        Ok(self.conn.query_row(&sql, [id], account).optional()?)
    }

    /// Adds the account to a profile, or updates the one of the same user on
    /// the same instance (which other profiles may use too).
    pub fn save_account(&self, profile: i64, new: &NewAccount<'_>, now: i64) -> Result<Account, StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        let sql = format!(
            "INSERT INTO provider_accounts
               (provider, instance_url, user_id, username, display_name, avatar_url, secret_ref, storage, created_at,
                login)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT (provider, instance_url, user_id) DO UPDATE SET
               username = excluded.username, display_name = excluded.display_name,
               avatar_url = excluded.avatar_url, storage = excluded.storage, login = excluded.login
             RETURNING {COLUMNS}"
        );
        let saved = tx.query_row(
            &sql,
            rusqlite::params![
                new.provider.as_str(),
                new.instance_url,
                new.user_id,
                new.username,
                new.display_name,
                new.avatar_url,
                new.secret_ref,
                new.storage.as_str(),
                now,
                new.login
            ],
            account,
        )?;
        tx.execute(
            "INSERT OR IGNORE INTO profile_accounts (profile_id, account_id) VALUES (?1, ?2)",
            (profile, saved.id),
        )?;
        tx.commit()?;
        Ok(saved)
    }

    /// Takes the account out of a profile; it stays stored until deleted.
    pub fn unlink_account(&self, profile: i64, id: i64) -> Result<(), StoreError> {
        self.conn.execute("DELETE FROM profile_accounts WHERE profile_id = ?1 AND account_id = ?2", (profile, id))?;
        Ok(())
    }

    pub fn delete_account(&self, id: i64) -> Result<(), StoreError> {
        self.conn.execute("DELETE FROM provider_accounts WHERE id = ?1", [id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accounts_round_trip_without_tokens() {
        let store = Store::open_in_memory().unwrap();
        let new = NewAccount {
            provider: ProviderKind::Gitlab,
            instance_url: "https://gitlab.com",
            user_id: "42",
            username: "ann",
            display_name: Some("Ann"),
            avatar_url: None,
            login: None,
            secret_ref: "gitlab:https://gitlab.com:42",
            storage: TokenStorage::Keyring,
        };
        let saved = store.save_account(1, &new, 1).unwrap();
        assert_eq!(saved.username, "ann");
        // The same user again updates the row.
        let again = store.save_account(1, &NewAccount { username: "ann2", ..new }, 2).unwrap();
        assert_eq!(again.id, saved.id);
        assert_eq!(store.list_accounts(1).unwrap().len(), 1);
        // A second profile shares the stored account, not the list.
        let other = store
            .create_profile(&crate::store::profiles::ProfileFields { name: "B".into(), ..Default::default() })
            .unwrap();
        assert!(store.list_accounts(other.id).unwrap().is_empty());
        assert_eq!(store.save_account(other.id, &NewAccount { username: "ann2", ..new }, 3).unwrap().id, saved.id);
        store.unlink_account(1, saved.id).unwrap();
        assert!(store.unused_accounts().unwrap().is_empty());
        store.delete_profile(other.id).unwrap();
        assert_eq!(store.unused_accounts().unwrap().len(), 1);
        // The secret name is not serialised.
        let json = serde_json::to_string(&again).unwrap();
        assert!(!json.contains("secret"), "{json}");
        store.delete_account(saved.id).unwrap();
        assert!(store.list_accounts(1).unwrap().is_empty());
    }
}
