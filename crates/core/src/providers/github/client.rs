//! The GitHub REST API client (GL-API-1..8). The token goes in the
//! `Authorization: Bearer` header only, to the API's own host.

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::providers::error::ProviderError;
use crate::providers::http::{Answer, Api, Auth, Page, link_has_next, normalize_instance};
use crate::providers::model::check_project_key;
use crate::security::secrets::Token;

/// Items per page asked from list endpoints (GitHub's maximum is 100).
pub const PER_PAGE: u32 = 50;

pub struct GithubClient {
    instance: String,
    api: Api,
}

/// The API root of a GitHub server: `https://api.github.com` for github.com,
/// `<server>/api/v3` for GitHub Enterprise Server.
pub fn api_root(instance: &str) -> String {
    let bare = instance.trim_end_matches('/');
    let lower = bare.to_ascii_lowercase();
    if lower == "https://github.com" || lower == "https://www.github.com" {
        "https://api.github.com".to_owned()
    } else {
        format!("{bare}/api/v3")
    }
}

/// `owner/repo`, checked, for a path.
pub fn repo_path(project: &str) -> Result<String, ProviderError> {
    check_project_key(project)?;
    if project.split('/').count() != 2 {
        return Err(ProviderError::InvalidInput("invalid repository"));
    }
    Ok(format!("/repos/{project}"))
}

impl GithubClient {
    pub fn new(instance_url: &str, token: Token) -> Result<Self, ProviderError> {
        let mut instance = normalize_instance(instance_url)?;
        if let Some(stripped) = instance.strip_suffix("/api/v3") {
            instance = stripped.to_owned();
        }
        if instance.eq_ignore_ascii_case("https://api.github.com")
            || instance.eq_ignore_ascii_case("https://www.github.com")
        {
            instance = "https://github.com".to_owned();
        }
        let api = Api::new(&api_root(&instance), Auth::Bearer(token))
            .with_header("Accept", "application/vnd.github+json")
            .with_header("X-GitHub-Api-Version", "2022-11-28");
        Ok(Self { instance, api })
    }

    /// The server's web address, e.g. `https://github.com`.
    pub fn instance(&self) -> &str {
        &self.instance
    }

    pub fn get<T: DeserializeOwned>(&self, path: &str, query: &[(&str, &str)]) -> Result<T, ProviderError> {
        self.api.get(path, query)
    }

    pub fn get_with_headers<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<Answer<T>, ProviderError> {
        self.api.get_with_headers(path, query)
    }

    /// One page of a list endpoint; the `Link` header says if there is a next
    /// one (GL-API-2). GitHub does not say how many there are.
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
        let mut all = vec![("page", page_text.as_str()), ("per_page", per_page.as_str())];
        all.extend_from_slice(query);
        let answer = self.api.get_with_headers::<Vec<T>>(path, &all)?;
        let next = link_has_next(&answer.headers).then_some(page + 1);
        Ok(Page { items: answer.body, next, total: None })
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
    fn api_roots() {
        assert_eq!(api_root("https://github.com"), "https://api.github.com");
        assert_eq!(api_root("https://ghe.example.org/"), "https://ghe.example.org/api/v3");
        let client = GithubClient::new("api.github.com", Token::new("t".into())).unwrap();
        assert_eq!(client.instance(), "https://github.com");
        let client = GithubClient::new("https://ghe.example.org/api/v3", Token::new("t".into())).unwrap();
        assert_eq!(client.instance(), "https://ghe.example.org");
    }

    #[test]
    fn repository_paths() {
        assert_eq!(repo_path("octo/hello").unwrap(), "/repos/octo/hello");
        assert!(repo_path("octo").is_err());
        assert!(repo_path("a/b/c").is_err());
        assert!(repo_path("../x").is_err());
    }
}
