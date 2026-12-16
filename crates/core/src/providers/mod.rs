//! Layer B: hosting providers (GitLab, GitHub, Bitbucket Cloud). Local Git
//! never depends on this module (ARCH-A2, GL-API-9).
//!
//! Every provider reads and writes the same model ([`model`]); a provider's
//! API is only called from its own module (PRV-1, GL-API-10), and code outside
//! goes through [`hosting::Hosting`], which picks the provider of an account.

pub mod accounts;
pub mod bitbucket;
pub mod error;
pub mod github;
pub mod gitlab;
pub mod hosting;
pub mod http;
pub mod links;
pub mod logs;
pub mod model;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Which service an account is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ProviderKind {
    Gitlab,
    Github,
    Bitbucket,
}

impl ProviderKind {
    /// The name stored in the database.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Gitlab => "gitlab",
            Self::Github => "github",
            Self::Bitbucket => "bitbucket",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "gitlab" => Some(Self::Gitlab),
            "github" => Some(Self::Github),
            "bitbucket" => Some(Self::Bitbucket),
            _ => None,
        }
    }

    /// The name shown to people.
    pub fn display_name(self) -> &'static str {
        match self {
            Self::Gitlab => "GitLab",
            Self::Github => "GitHub",
            Self::Bitbucket => "Bitbucket",
        }
    }
}
