//! Adding, checking and removing accounts of every provider (GL-ACC-1..8,
//! GL-SEC-1..9, PRV-7), and which account answers a Git credential prompt.

use serde::Serialize;
use ts_rs::TS;

use super::ProviderKind;
use super::error::ProviderError;
use super::hosting::Hosting;
use super::model::{TokenInfo, User};
use crate::security::secrets::{SecretError, Secrets, Token};
use crate::store::Store;
use crate::store::accounts::{Account, NewAccount, TokenStorage};

#[derive(Debug, thiserror::Error)]
pub enum AccountError {
    #[error(transparent)]
    Provider(#[from] ProviderError),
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

/// How an account is doing, for the settings (GL-ACC-7, GL-ACC-8).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase", tag = "state")]
#[ts(export)]
pub enum AccountStatus {
    Connected {
        user: User,
        /// What is known of the token; `None` when the provider does not say.
        token: Option<TokenInfo>,
        /// Scopes or permissions the token lacks: browsing may work, some
        /// actions do not.
        missing: Vec<String>,
    },
    /// The token was refused: wrong, expired or revoked.
    TokenRefused,
    /// A session token lost with the last restart.
    NoToken,
    /// The server could not be reached; the message says why.
    Unreachable { message: String },
}

/// What the user gives to add an account.
pub struct Credentials<'a> {
    pub provider: ProviderKind,
    /// The web address of the server, e.g. `https://gitlab.com`.
    pub instance_url: &'a str,
    /// The name the API signs in with, where the token alone is not enough
    /// (Bitbucket: the Atlassian account's e-mail).
    pub login: Option<&'a str>,
    pub token: Token,
}

fn secret_ref(provider: ProviderKind, instance: &str, user_id: &str) -> String {
    match provider {
        // Kept as in 1.0, so stored tokens are found after the update (PRV-4).
        ProviderKind::Gitlab => format!("gitlab:{instance}:{user_id}"),
        other => format!("{}:{instance}:{user_id}", other.as_str()),
    }
}

/// Asks the provider who owns the token (GL-ACC-3, 4, 6). No storage is
/// touched, so it can run without holding the database. Gives the
/// normalised instance address and the user.
pub fn verify(credentials: &Credentials<'_>) -> Result<(String, User), AccountError> {
    let hosting =
        Hosting::connect(credentials.provider, credentials.instance_url, credentials.login, credentials.token.clone())?;
    let user = hosting.current_user()?;
    Ok((hosting.instance().to_owned(), user))
}

/// Stores a verified account: the token in the Secret Service (or memory),
/// the metadata in the database (GL-ACC-1, GL-SEC-1..3).
#[allow(clippy::too_many_arguments)]
pub fn save(
    store: &Store,
    profile: i64,
    secrets: &Secrets,
    credentials: &Credentials<'_>,
    instance: &str,
    user: &User,
    storage: TokenStorage,
    now: i64,
) -> Result<Account, AccountError> {
    let secret = secret_ref(credentials.provider, instance, &user.id);
    if let Some(old) = store.account_by_secret(&secret)?
        && old.storage != storage
    {
        secrets.delete(&old.secret_ref)?;
    }
    secrets.store(&secret, &credentials.token, storage)?;
    Ok(store.save_account(
        profile,
        &NewAccount {
            provider: credentials.provider,
            instance_url: instance,
            user_id: &user.id,
            username: &user.username,
            display_name: Some(&user.name).filter(|name| !name.is_empty()).map(String::as_str),
            avatar_url: user.avatar_url.as_deref(),
            login: credentials.login,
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

/// A client for the account, made without holding the database.
pub fn hosting(store: &Store, secrets: &Secrets, id: i64) -> Result<(Account, Hosting), AccountError> {
    let (account, token) = credentials(store, secrets, id)?;
    let hosting = Hosting::for_account(&account, token)?;
    Ok((account, hosting))
}

/// Takes an account out of a profile. The token and the account go once no
/// profile uses them (GL-SEC-7, PROF-5).
pub fn remove(store: &Store, secrets: &Secrets, profile: i64, id: i64) -> Result<(), AccountError> {
    store.unlink_account(profile, id)?;
    remove_unused(store, secrets)
}

/// Deletes accounts without a profile, the token first.
pub fn remove_unused(store: &Store, secrets: &Secrets) -> Result<(), AccountError> {
    for account in store.unused_accounts()? {
        secrets.delete(&account.secret_ref)?;
        store.delete_account(account.id)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GitPrompt {
    Username,
    Password,
}

/// The user names Git over HTTPS may carry for an account's token: its own
/// name and the fixed names each provider documents for tokens.
fn git_user_names(account: &Account) -> Vec<&str> {
    let mut names = vec![account.username.as_str()];
    names.extend(match account.provider {
        ProviderKind::Gitlab => ["oauth2"].as_slice(),
        ProviderKind::Github => ["x-access-token", "oauth2"].as_slice(),
        ProviderKind::Bitbucket => ["x-bitbucket-api-token-auth", "x-token-auth"].as_slice(),
    });
    names
}

/// The user name Git is given for an account (GL-SEC-6): Bitbucket API
/// tokens need its fixed name; GitLab and GitHub take the account's.
pub fn git_username(account: &Account) -> &str {
    match account.provider {
        ProviderKind::Bitbucket => "x-bitbucket-api-token-auth",
        ProviderKind::Gitlab | ProviderKind::Github => &account.username,
    }
}

/// The account that can answer a Git credential prompt such as
/// `Username for 'https://host': ` or `Password for 'https://user@host': `:
/// one whose server the URL belongs to, and, for a password, whose user
/// name is the one in the URL (or none, or a name the provider uses for
/// tokens). Git over HTTPS then uses the account's token.
///
/// Older Git writes the user name of the URL as it is, so a crafted one can
/// look like the address of another server: what is not plain gets no answer.
pub fn account_for_prompt<'a>(prompt: &str, accounts: &'a [Account]) -> Option<(&'a Account, GitPrompt)> {
    let (kind, rest) = if let Some(rest) = prompt.strip_prefix("Username for '") {
        (GitPrompt::Username, rest)
    } else {
        (GitPrompt::Password, prompt.strip_prefix("Password for '")?)
    };
    let url = rest.trim_end_matches(' ').strip_suffix("':")?;
    if url.contains(|c: char| c == '\'' || c.is_control() || c.is_whitespace()) {
        return None;
    }
    let (scheme, rest) = url.split_once("://")?;
    if !scheme.eq_ignore_ascii_case("https") && !scheme.eq_ignore_ascii_case("http") {
        return None;
    }
    let (user, host_path) = match rest.split_once('@') {
        Some((user, host)) if !user.contains('/') && !host.contains('@') => (Some(user), host),
        Some(_) => return None,
        None => (None, rest),
    };
    let target = format!("{}://{}", scheme.to_ascii_lowercase(), host_path.to_ascii_lowercase());
    accounts.iter().find_map(|account| {
        let instance = account.instance_url.to_ascii_lowercase();
        let same_server = target == instance || target.starts_with(&format!("{instance}/"));
        let same_user = user.is_none_or(|u| git_user_names(account).contains(&u));
        (same_server && same_user).then_some((account, kind))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn account(provider: ProviderKind, instance: &str, username: &str) -> Account {
        Account {
            id: 1,
            provider,
            instance_url: instance.into(),
            user_id: "1".into(),
            username: username.into(),
            display_name: None,
            avatar_url: None,
            login: None,
            storage: TokenStorage::Keyring,
            secret_ref: "x".into(),
        }
    }

    #[test]
    fn git_prompts_find_the_account_of_their_server() {
        let accounts = [account(ProviderKind::Gitlab, "https://gitlab.example.com", "jdoe")];
        let found = |prompt: &str| account_for_prompt(prompt, &accounts).map(|(_, kind)| kind);
        assert_eq!(found("Username for 'https://gitlab.example.com': "), Some(GitPrompt::Username));
        assert_eq!(found("Password for 'https://jdoe@gitlab.example.com': "), Some(GitPrompt::Password));
        assert_eq!(found("Password for 'https://oauth2@gitlab.example.com': "), Some(GitPrompt::Password));
        // User names that look like the address of the server.
        for crafted in [
            "https://oauth2@gitlab.example.com'@evil.com",
            "https://oauth2@gitlab.example.com': @evil.com",
            "https://oauth2@gitlab.example.com@evil.com",
            "https://gitlab.example.com/x@evil.com",
            "https://oauth2@gitlab.example.com/x@evil.com",
            "https://oauth2@gitlab.example.com/\n@evil.com",
        ] {
            assert_eq!(found(&format!("Password for '{crafted}': ")), None, "{crafted}");
        }
        // Another user name, another server, SSH: the user answers.
        assert_eq!(found("Password for 'https://someone@gitlab.example.com': "), None);
        assert_eq!(found("Username for 'https://gitlab.example.com.evil.com': "), None);
        assert_eq!(found("Username for 'https://gitlab.com': "), None);
        assert_eq!(found("Enter passphrase for key '/home/u/.ssh/id_ed25519': "), None);
        // An instance under a path.
        let sub = [account(ProviderKind::Gitlab, "https://host/gitlab", "ann")];
        assert!(account_for_prompt("Username for 'https://host/gitlab/group/p.git': ", &sub).is_some());
        assert!(account_for_prompt("Username for 'https://host/gitlabx': ", &sub).is_none());
    }

    #[test]
    fn token_user_names_of_each_provider() {
        let accounts = [
            account(ProviderKind::Github, "https://github.com", "octo"),
            account(ProviderKind::Bitbucket, "https://bitbucket.org", "bo"),
        ];
        let found = |prompt: &str| account_for_prompt(prompt, &accounts).map(|(a, _)| a.provider);
        assert_eq!(found("Password for 'https://x-access-token@github.com': "), Some(ProviderKind::Github));
        assert_eq!(found("Password for 'https://octo@github.com': "), Some(ProviderKind::Github));
        assert_eq!(
            found("Password for 'https://x-bitbucket-api-token-auth@bitbucket.org': "),
            Some(ProviderKind::Bitbucket)
        );
        assert_eq!(found("Password for 'https://bo@bitbucket.org': "), Some(ProviderKind::Bitbucket));
        assert_eq!(found("Password for 'https://oauth2@bitbucket.org': "), None);
        assert_eq!(git_username(&accounts[0]), "octo");
        assert_eq!(git_username(&accounts[1]), "x-bitbucket-api-token-auth");
    }
}
