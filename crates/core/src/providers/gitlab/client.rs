//! The GitLab REST API v4 client (GL-API-1..8). The token is sent in the
//! `PRIVATE-TOKEN` header only and never appears in errors (GL-SEC-5).

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::providers::error::ProviderError;
use crate::providers::http::{Api, Auth, Page, encode_path, header_number, normalize_instance};
use crate::providers::model::check_project_key;
use crate::security::secrets::Token;

/// Items per page asked from list endpoints (GitLab's maximum is 100).
pub const PER_PAGE: u32 = 50;

pub struct GitlabClient {
    instance: String,
    api: Api,
}

/// `https://host/gitlab/api/v4/` → `https://host/gitlab`.
pub fn instance_address(url: &str) -> Result<String, ProviderError> {
    let url = normalize_instance(url)?;
    Ok(url.strip_suffix("/api/v4").map(str::to_owned).unwrap_or(url))
}

/// A project key as GitLab takes it in a path: its id, or its encoded path.
pub fn project_path(project: &str) -> Result<String, ProviderError> {
    check_project_key(project)?;
    Ok(encode_path(project))
}

impl GitlabClient {
    pub fn new(instance_url: &str, token: Token) -> Result<Self, ProviderError> {
        let instance = instance_address(instance_url)?;
        let api = Api::new(&format!("{instance}/api/v4"), Auth::PrivateToken(token));
        Ok(Self { instance, api })
    }

    /// The instance address, e.g. `https://code.example.org`.
    pub fn instance(&self) -> &str {
        &self.instance
    }

    /// `GET path` with query parameters, as JSON.
    pub fn get<T: DeserializeOwned>(&self, path: &str, query: &[(&str, &str)]) -> Result<T, ProviderError> {
        self.api.get(path, query)
    }

    /// One page of a list endpoint (GL-API-2): `x-next-page` and `x-total`.
    pub fn page<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
        page: u32,
    ) -> Result<Page<T>, ProviderError> {
        let page_text = page.max(1).to_string();
        let per_page = PER_PAGE.to_string();
        let mut all = vec![("page", page_text.as_str()), ("per_page", per_page.as_str())];
        all.extend_from_slice(query);
        let answer = self.api.get_with_headers::<Vec<T>>(path, &all)?;
        Ok(Page {
            next: header_number(&answer.headers, "x-next-page"),
            total: header_number(&answer.headers, "x-total"),
            items: answer.body,
        })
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
            let found = self.page(path, query, page)?;
            all.extend(found.items);
            match found.next {
                Some(next) if all.len() < limit && next > page => page = next,
                _ => return Ok(all),
            }
        }
    }

    /// A request with a JSON body (`POST`, `PUT`), answered with JSON.
    pub fn send<B: Serialize, T: DeserializeOwned>(
        &self,
        method: &str,
        path: &str,
        body: &B,
    ) -> Result<T, ProviderError> {
        self.api.send(method, path, body)
    }

    /// Raw text, e.g. a job log (GL-CI-3), up to `limit` bytes.
    pub fn text(&self, path: &str, limit: u64) -> Result<String, ProviderError> {
        self.api.text(path, limit)
    }

    /// An avatar image; relative paths (`/uploads/...`) are on the instance.
    /// The token goes to the instance only.
    pub fn image(&self, url: &str) -> Result<(String, Vec<u8>), ProviderError> {
        let full = if url.starts_with('/') { format!("{}{url}", self.instance) } else { url.to_owned() };
        self.api.image(&full)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instance_addresses() {
        assert_eq!(instance_address("https://host/gitlab/api/v4").unwrap(), "https://host/gitlab");
        assert_eq!(instance_address("gitlab.com").unwrap(), "https://gitlab.com");
    }

    #[test]
    fn project_keys_in_paths() {
        assert_eq!(project_path("42").unwrap(), "42");
        assert_eq!(project_path("web/shop_site").unwrap(), "web%2Fshop_site");
        assert!(project_path("../x").is_err());
    }
}
