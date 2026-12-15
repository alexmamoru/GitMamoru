//! The GitLab REST API v4 client (GL-API-1..8). The token is sent in the
//! `PRIVATE-TOKEN` header only and never appears in errors (GL-SEC-5).

use std::time::Duration;

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::security::redact::redact;
use crate::security::secrets::Token;

/// Items per page asked from list endpoints (GitLab's maximum is 100).
pub const PER_PAGE: u32 = 50;

#[derive(Debug, thiserror::Error)]
pub enum GitlabError {
    #[error("invalid input: {0}")]
    InvalidInput(&'static str),
    /// 401: the token is wrong, expired or revoked (GL-ACC-8, GL-API-7).
    #[error("the token was refused")]
    Unauthorized,
    /// 403: the token lacks a scope, or the user lacks a permission (GL-API-4).
    #[error("forbidden: {0}")]
    Forbidden(String),
    #[error("not found")]
    NotFound,
    /// 429 (GL-API-3); seconds to wait when GitLab says.
    #[error("rate limited")]
    RateLimited(Option<u64>),
    /// No connection, DNS, TLS, timeout (GL-API-6).
    #[error("network: {0}")]
    Network(String),
    /// Any other answer; the message is GitLab's, redacted.
    #[error("GitLab answered {status}: {message}")]
    Failed { status: u16, message: String },
    #[error("unexpected answer: {0}")]
    Unexpected(String),
}

/// `https://gitlab.com`, `gitlab.example.org`, `https://host/gitlab/` →
/// `https://gitlab.com`, `https://gitlab.example.org`, `https://host/gitlab`.
pub fn normalize_instance(url: &str) -> Result<String, GitlabError> {
    let mut url = url.trim().to_owned();
    if url.is_empty() || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(GitlabError::InvalidInput("invalid instance address"));
    }
    if !url.contains("://") {
        url = format!("https://{url}");
    }
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err(GitlabError::InvalidInput("the instance address must use https or http"));
    }
    let rest = &url[url.find("://").map_or(0, |i| i + 3)..];
    let host = rest.split('/').next().unwrap_or_default();
    if host.is_empty() || host.contains('@') {
        return Err(GitlabError::InvalidInput("invalid instance address"));
    }
    let mut url = url.trim_end_matches('/').to_owned();
    if let Some(stripped) = url.strip_suffix("/api/v4") {
        url = stripped.to_owned();
    }
    Ok(url)
}

pub struct GitlabClient {
    api: String,
    token: Token,
    agent: ureq::Agent,
}

/// One page of a list, and the next page number if there is one (GL-API-2).
pub struct Page<T> {
    pub items: Vec<T>,
    pub next: Option<u32>,
    pub total: Option<u32>,
}

fn agent() -> ureq::Agent {
    use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(30)))
        .http_status_as_error(false)
        .user_agent(concat!("GitMamoru/", env!("CARGO_PKG_VERSION")))
        // The system's certificate store, so self-hosted instances with a
        // company certificate authority work.
        .tls_config(
            TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build(),
        )
        .build()
        .into()
}

fn header_number(response: &ureq::http::Response<ureq::Body>, name: &str) -> Option<u32> {
    response.headers().get(name)?.to_str().ok()?.trim().parse().ok()
}

fn network(error: &ureq::Error) -> GitlabError {
    GitlabError::Network(redact(&error.to_string()).into_owned())
}

/// The longest wait GitLab may ask for that a read waits out itself; longer
/// ones are reported (GL-API-3).
const SHORT_WAIT_SECONDS: u64 = 10;

/// Runs a read, and once more after a short "retry after" (429) (GL-API-3).
/// Only reads: they are safe to repeat.
fn reading<T>(read: impl Fn() -> Result<T, GitlabError>) -> Result<T, GitlabError> {
    match read() {
        Err(GitlabError::RateLimited(Some(seconds))) if seconds <= SHORT_WAIT_SECONDS => {
            std::thread::sleep(std::time::Duration::from_secs(seconds.max(1)));
            read()
        }
        other => other,
    }
}

impl GitlabClient {
    /// `GET path` with query parameters, as JSON.
    pub fn get<T: DeserializeOwned>(&self, path: &str, query: &[(&str, &str)]) -> Result<T, GitlabError> {
        reading(|| self.get_once(path, query))
    }

    /// One page of a list endpoint (GL-API-2).
    pub fn page<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
        page: u32,
    ) -> Result<Page<T>, GitlabError> {
        reading(|| self.page_once(path, query, page))
    }

    /// Raw text, e.g. a job log (GL-CI-3).
    pub fn text(&self, path: &str) -> Result<String, GitlabError> {
        reading(|| self.text_once(path))
    }

    pub fn new(instance_url: &str, token: Token) -> Result<Self, GitlabError> {
        let instance = normalize_instance(instance_url)?;
        Ok(Self { api: format!("{instance}/api/v4"), token, agent: agent() })
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.api, path)
    }

    /// Turns a response into its body, or into the error GitLab reported.
    fn check(mut response: ureq::http::Response<ureq::Body>) -> Result<ureq::http::Response<ureq::Body>, GitlabError> {
        let status = response.status().as_u16();
        if (200..300).contains(&status) {
            return Ok(response);
        }
        let retry =
            response.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse().ok());
        let body = response.body_mut().read_to_string().unwrap_or_default();
        let message = serde_json::from_str::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| {
                let field = v.get("message").or_else(|| v.get("error_description")).or_else(|| v.get("error"))?;
                Some(match field {
                    serde_json::Value::String(text) => text.clone(),
                    other => other.to_string(),
                })
            })
            .unwrap_or_default();
        let message = redact(&message).chars().take(500).collect::<String>();
        Err(match status {
            401 => GitlabError::Unauthorized,
            403 => GitlabError::Forbidden(message),
            404 => GitlabError::NotFound,
            429 => GitlabError::RateLimited(retry),
            _ => GitlabError::Failed { status, message },
        })
    }

    /// `GET path` with query parameters, as JSON.
    fn get_once<T: DeserializeOwned>(&self, path: &str, query: &[(&str, &str)]) -> Result<T, GitlabError> {
        let mut request = self.agent.get(self.url(path)).header("PRIVATE-TOKEN", self.token.expose());
        for (key, value) in query {
            request = request.query(*key, *value);
        }
        let response = Self::check(request.call().map_err(|e| network(&e))?)?;
        let mut response = response;
        response.body_mut().read_json().map_err(|e| GitlabError::Unexpected(e.to_string()))
    }

    /// One page of a list endpoint.
    fn page_once<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
        page: u32,
    ) -> Result<Page<T>, GitlabError> {
        let page_text = page.max(1).to_string();
        let per_page = PER_PAGE.to_string();
        let mut request = self
            .agent
            .get(self.url(path))
            .header("PRIVATE-TOKEN", self.token.expose())
            .query("page", &page_text)
            .query("per_page", &per_page);
        for (key, value) in query {
            request = request.query(*key, *value);
        }
        let mut response = Self::check(request.call().map_err(|e| network(&e))?)?;
        let next = header_number(&response, "x-next-page");
        let total = header_number(&response, "x-total");
        let items = response.body_mut().read_json().map_err(|e| GitlabError::Unexpected(e.to_string()))?;
        Ok(Page { items, next, total })
    }

    /// A request with a JSON body (`POST`, `PUT`), answered with JSON.
    pub fn send<B: Serialize, T: DeserializeOwned>(
        &self,
        method: &str,
        path: &str,
        body: &B,
    ) -> Result<T, GitlabError> {
        let url = self.url(path);
        let response = match method {
            "POST" => self.agent.post(&url).header("PRIVATE-TOKEN", self.token.expose()).send_json(body),
            "PUT" => self.agent.put(&url).header("PRIVATE-TOKEN", self.token.expose()).send_json(body),
            _ => return Err(GitlabError::InvalidInput("unsupported method")),
        };
        let mut response = Self::check(response.map_err(|e| network(&e))?)?;
        response.body_mut().read_json().map_err(|e| GitlabError::Unexpected(e.to_string()))
    }

    /// `DELETE path`.
    pub fn delete(&self, path: &str) -> Result<(), GitlabError> {
        let response = self.agent.delete(self.url(path)).header("PRIVATE-TOKEN", self.token.expose()).call();
        Self::check(response.map_err(|e| network(&e))?)?;
        Ok(())
    }

    /// Raw text, e.g. a job log (GL-CI-3).
    fn text_once(&self, path: &str) -> Result<String, GitlabError> {
        let response = self.agent.get(self.url(path)).header("PRIVATE-TOKEN", self.token.expose()).call();
        let mut response = Self::check(response.map_err(|e| network(&e))?)?;
        response.body_mut().read_to_string().map_err(|e| GitlabError::Unexpected(e.to_string()))
    }
}

/// Largest avatar accepted, in bytes.
const MAX_IMAGE_BYTES: u64 = 1024 * 1024;

impl GitlabClient {
    /// The instance address, e.g. `https://code.example.org`.
    pub fn instance(&self) -> &str {
        self.api.strip_suffix("/api/v4").unwrap_or(&self.api)
    }

    /// An avatar image: its type and bytes. The token is sent only to the
    /// instance itself; other hosts (e.g. Gravatar) are asked without it.
    /// Only images up to 1 MiB.
    pub fn image(&self, url: &str) -> Result<(String, Vec<u8>), GitlabError> {
        let lower = url.to_ascii_lowercase();
        if !(lower.starts_with("https://") || lower.starts_with("http://"))
            || url.chars().any(|c| c.is_whitespace() || c.is_control())
        {
            return Err(GitlabError::InvalidInput("invalid image address"));
        }
        // Relative avatar paths ("/uploads/...") belong to the instance.
        let own = lower.starts_with(&format!("{}/", self.instance().to_ascii_lowercase()));
        let mut request = self.agent.get(url);
        if own {
            request = request.header("PRIVATE-TOKEN", self.token.expose());
        }
        let mut response = Self::check(request.call().map_err(|e| network(&e))?)?;
        let kind = response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/png")
            .split(';')
            .next()
            .unwrap_or("image/png")
            .trim()
            .to_owned();
        if !kind.starts_with("image/") {
            return Err(GitlabError::Unexpected("not an image".into()));
        }
        let bytes = response
            .body_mut()
            .with_config()
            .limit(MAX_IMAGE_BYTES)
            .read_to_vec()
            .map_err(|e| GitlabError::Unexpected(e.to_string()))?;
        Ok((kind, bytes))
    }
}

/// A project path for the URL: `group/sub/project` → `group%2Fsub%2Fproject`.
pub fn encode_path(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instance_addresses() {
        assert_eq!(normalize_instance("gitlab.com").unwrap(), "https://gitlab.com");
        assert_eq!(normalize_instance(" https://code.example.org/ ").unwrap(), "https://code.example.org");
        assert_eq!(normalize_instance("https://host/gitlab/api/v4").unwrap(), "https://host/gitlab");
        assert_eq!(normalize_instance("http://localhost:8080").unwrap(), "http://localhost:8080");
        for bad in ["", "ftp://host", "https://user:pw@host", "https://", "a b"] {
            assert!(normalize_instance(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn project_paths_are_encoded() {
        assert_eq!(encode_path("web/shop_site"), "web%2Fshop_site");
    }
}
