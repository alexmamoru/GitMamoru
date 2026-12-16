//! The Bitbucket Cloud REST API 2.0 client (GL-API-1..8). The API signs in
//! with the Atlassian account's e-mail and an API token (`Authorization:
//! Basic`), sent to the API's own host only.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::providers::error::ProviderError;
use crate::providers::http::{Api, Auth, Page, encode_path, normalize_instance};
use crate::providers::model::check_project_key;
use crate::security::secrets::Token;

/// Items per page asked from list endpoints (Bitbucket's maximum is 100 for
/// most of them).
pub const PER_PAGE: u32 = 50;

/// Bitbucket Cloud's web address.
pub const CLOUD: &str = "https://bitbucket.org";

pub struct BitbucketClient {
    instance: String,
    api: Api,
}

/// A page as Bitbucket answers it: the items, and a link when there is more.
#[derive(Deserialize)]
pub struct BbPage<T> {
    #[serde(default = "Vec::new")]
    pub values: Vec<T>,
    #[serde(default)]
    pub next: Option<String>,
    #[serde(default)]
    pub size: Option<u32>,
}

/// `workspace/repo`, checked, for a path.
pub fn repo_path(project: &str) -> Result<String, ProviderError> {
    check_project_key(project)?;
    if project.split('/').count() != 2 {
        return Err(ProviderError::InvalidInput("invalid repository"));
    }
    Ok(format!("/repositories/{project}"))
}

/// A UUID such as `{1b2c…}` for a path.
pub fn uuid_path(uuid: &str) -> Result<String, ProviderError> {
    let inner = uuid.trim_start_matches('{').trim_end_matches('}');
    if inner.is_empty() || !inner.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err(ProviderError::InvalidInput("invalid id"));
    }
    Ok(encode_path(&format!("{{{inner}}}")))
}

impl BitbucketClient {
    /// `login` is the Atlassian account's e-mail; Bitbucket's API needs it
    /// with the token.
    pub fn new(instance_url: &str, login: Option<&str>, token: Token) -> Result<Self, ProviderError> {
        let login = login
            .filter(|l| !l.trim().is_empty())
            .ok_or(ProviderError::InvalidInput("Bitbucket needs the e-mail of the Atlassian account with the token"))?;
        let instance = normalize_instance(instance_url)?;
        let lower = instance.to_ascii_lowercase();
        let (instance, base) =
            if lower == CLOUD || lower == "https://api.bitbucket.org" || lower == "https://www.bitbucket.org" {
                (CLOUD.to_owned(), "https://api.bitbucket.org/2.0".to_owned())
            } else {
                // A stand-in server for tests answers at `<address>/2.0`.
                let base = format!("{}/2.0", instance.trim_end_matches("/2.0"));
                (instance.trim_end_matches("/2.0").to_owned(), base)
            };
        // Debug builds can be pointed at a stand-in Bitbucket for checks in
        // the sandbox (DEVELOPMENT.md, "Stand-in servers").
        #[cfg(debug_assertions)]
        let base = std::env::var("GITMAMORU_BITBUCKET_API").unwrap_or(base);
        let api = Api::new(&base, Auth::Basic { login: login.trim().to_owned(), token });
        Ok(Self { instance, api })
    }

    /// The web address, `https://bitbucket.org`.
    pub fn instance(&self) -> &str {
        &self.instance
    }

    pub fn get<T: DeserializeOwned>(&self, path: &str, query: &[(&str, &str)]) -> Result<T, ProviderError> {
        self.api.get(path, query)
    }

    /// One page of a list endpoint (GL-API-2).
    pub fn page<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
        page: u32,
        per_page: u32,
    ) -> Result<Page<T>, ProviderError> {
        let page = page.max(1);
        let page_text = page.to_string();
        let per_page = per_page.to_string();
        let mut all = vec![("page", page_text.as_str()), ("pagelen", per_page.as_str())];
        all.extend_from_slice(query);
        let found: BbPage<T> = self.api.get(path, &all)?;
        Ok(Page { next: found.next.is_some().then_some(page + 1), total: found.size, items: found.values })
    }

    /// Every page of a list, up to `limit` items.
    pub fn all<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
        limit: usize,
    ) -> Result<Vec<T>, ProviderError> {
        let mut all = Vec::new();
        let mut page = 1;
        loop {
            let found = self.page(path, query, page, 100)?;
            all.extend(found.items);
            match found.next {
                Some(next) if all.len() < limit => page = next,
                _ => return Ok(all),
            }
        }
    }

    pub fn send<B: Serialize, T: DeserializeOwned>(
        &self,
        method: &str,
        path: &str,
        body: &B,
    ) -> Result<T, ProviderError> {
        self.api.send(method, path, body)
    }

    pub fn delete(&self, path: &str) -> Result<(), ProviderError> {
        self.api.delete(path)
    }

    pub fn text(&self, path: &str, limit: u64) -> Result<String, ProviderError> {
        self.api.text(path, limit)
    }

    pub fn image(&self, url: &str) -> Result<(String, Vec<u8>), ProviderError> {
        self.api.image(url)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_and_paths() {
        let client = BitbucketClient::new("bitbucket.org", Some("ann@example.org"), Token::new("t".into())).unwrap();
        assert_eq!(client.instance(), CLOUD);
        assert!(BitbucketClient::new(CLOUD, None, Token::new("t".into())).is_err(), "the e-mail is needed");
        assert_eq!(repo_path("team/shop").unwrap(), "/repositories/team/shop");
        assert!(repo_path("team").is_err());
        assert_eq!(uuid_path("{0a-1b}").unwrap(), "%7B0a-1b%7D");
        assert!(uuid_path("{../x}").is_err());
    }
}
