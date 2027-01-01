//! HTTP for every provider's REST API (GL-API-1..8): one agent with the
//! system's certificates, the token in a header only, errors mapped, short
//! "retry after" waits taken for reads.

use std::sync::LazyLock;
use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use serde::de::DeserializeOwned;
use ts_rs::TS;
use ureq::http::HeaderMap;

use super::error::ProviderError;
use super::model::Paged;
use crate::security::redact::redact;
use crate::security::secrets::Token;

/// How a request carries the token. It is never put in a URL (GL-SEC-5).
pub enum Auth {
    /// `Authorization: Bearer` (GitHub).
    Bearer(Token),
    /// `Authorization: Basic` with a login (Bitbucket: the Atlassian e-mail).
    Basic { login: String, token: Token },
}

pub struct Api {
    /// The API root, e.g. `https://gitlab.com/api/v4`.
    base: String,
    /// `scheme://host[:port]` of the API: the only origin the token is sent to.
    origin: String,
    auth: Auth,
    agent: ureq::Agent,
    /// Extra headers on every request (GitHub's API version).
    extra: Vec<(&'static str, &'static str)>,
}

/// A JSON answer and the headers that came with it (pagination, scopes).
pub struct Answer<T> {
    pub body: T,
    pub headers: HeaderMap,
}

/// One page of a list, as each provider's module reads it (GL-API-2).
pub struct Page<T> {
    pub items: Vec<T>,
    pub next: Option<u32>,
    pub total: Option<u32>,
}

impl<T> Page<T> {
    /// The page in the shared model.
    pub fn map<U: TS>(self, item: impl FnMut(T) -> U) -> Paged<U> {
        Paged { items: self.items.into_iter().map(item).collect(), next: self.next, total: self.total }
    }
}

/// Every page of a list as `read` gives them, up to `limit` items.
pub fn all_pages<T>(
    limit: usize,
    read: impl Fn(u32) -> Result<Page<T>, ProviderError>,
) -> Result<Vec<T>, ProviderError> {
    let mut all = Vec::new();
    let mut page = 1;
    loop {
        let found = read(page)?;
        all.extend(found.items);
        match found.next {
            Some(next) if all.len() < limit && next > page => page = next,
            _ => return Ok(all),
        }
    }
}

/// The longest wait a provider may ask for that a read waits out itself;
/// longer ones are reported (GL-API-3).
const SHORT_WAIT_SECONDS: u64 = 10;

/// Largest image accepted, in bytes.
const MAX_IMAGE_BYTES: u64 = 1024 * 1024;

/// One for the whole run, so that connections are used again.
fn agent() -> ureq::Agent {
    static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| agent_with(Duration::from_secs(30), false));
    AGENT.clone()
}

fn agent_with(timeout: Duration, https_only: bool) -> ureq::Agent {
    use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
    ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .https_only(https_only)
        .http_status_as_error(false)
        // The `Authorization` header stays with the server it is for.
        .redirect_auth_headers(ureq::config::RedirectAuthHeaders::SameHost)
        .user_agent(concat!("GitMamoru/", env!("CARGO_PKG_VERSION")))
        // The system's certificate store, so self-hosted servers with a
        // company certificate authority work.
        .tls_config(
            TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build(),
        )
        .build()
        .into()
}

fn network(error: &ureq::Error) -> ProviderError {
    ProviderError::Network(redact(&error.to_string()).into_owned())
}

/// A header as text.
pub fn header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name)?.to_str().ok().map(str::trim)
}

/// A header as a number.
pub fn header_number<T: std::str::FromStr>(headers: &HeaderMap, name: &str) -> Option<T> {
    header(headers, name)?.parse().ok()
}

/// Whether a `Link` header names a next page (RFC 8288, used by GitHub).
pub fn link_has_next(headers: &HeaderMap) -> bool {
    header(headers, "link").is_some_and(|link| link.split(',').any(|part| part.contains("rel=\"next\"")))
}

/// Runs a read, and once more after a short "retry after" (GL-API-3). Only
/// reads: they are safe to repeat.
fn reading<T>(read: impl Fn() -> Result<T, ProviderError>) -> Result<T, ProviderError> {
    match read() {
        Err(ProviderError::RateLimited(Some(seconds))) if seconds <= SHORT_WAIT_SECONDS => {
            std::thread::sleep(Duration::from_secs(seconds.max(1)));
            read()
        }
        other => other,
    }
}

/// `scheme://host[:port]` of a URL, lower case.
fn origin_of(url: &str) -> String {
    let lower = url.to_ascii_lowercase();
    let start = lower.find("://").map_or(0, |i| i + 3);
    let end = lower[start..].find('/').map_or(lower.len(), |i| start + i);
    lower[..end].to_owned()
}

/// The seconds a rate-limited answer asks to wait: `retry-after`, or the
/// reset time of an exhausted quota (GitHub's `x-ratelimit-*`).
fn wait_seconds(headers: &HeaderMap) -> Option<u64> {
    if let Some(seconds) = header_number(headers, "retry-after") {
        return Some(seconds);
    }
    let reset: u64 = header_number(headers, "x-ratelimit-reset")?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
    Some(reset.saturating_sub(now).max(1))
}

/// The message of an error answer: `message`, `error_description`, `error`,
/// or `error.message` (Bitbucket).
fn error_message(body: &str) -> String {
    let message = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| {
            let field = v.get("message").or_else(|| v.get("error_description")).or_else(|| v.get("error"))?;
            Some(match field {
                serde_json::Value::String(text) => text.clone(),
                serde_json::Value::Object(inner) => match inner.get("message") {
                    Some(serde_json::Value::String(text)) => text.clone(),
                    _ => field.to_string(),
                },
                other => other.to_string(),
            })
        })
        .unwrap_or_default();
    // GitHub's validation errors list what is wrong.
    let details: Vec<String> = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v.get("errors").and_then(|e| e.as_array()).cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|e| e.get("message").and_then(|m| m.as_str()).map(str::to_owned))
        .collect();
    let message = if details.is_empty() { message } else { format!("{message}: {}", details.join("; ")) };
    redact(&message).chars().take(500).collect()
}

impl Api {
    pub fn new(base: &str, auth: Auth) -> Self {
        let base = base.trim_end_matches('/').to_owned();
        Self { origin: origin_of(&base), base, auth, agent: agent(), extra: Vec::new() }
    }

    /// Adds a header sent with every request.
    pub fn with_header(mut self, name: &'static str, value: &'static str) -> Self {
        self.extra.push((name, value));
        self
    }

    fn url(&self, path: &str) -> String {
        if path.starts_with("https://") || path.starts_with("http://") {
            path.to_owned()
        } else {
            format!("{}{path}", self.base)
        }
    }

    /// Adds the token, but only for the API's own origin.
    fn authorised<B>(&self, url: &str, mut request: ureq::RequestBuilder<B>) -> ureq::RequestBuilder<B> {
        for (name, value) in &self.extra {
            request = request.header(*name, *value);
        }
        if origin_of(url) != self.origin {
            return request;
        }
        match &self.auth {
            Auth::Bearer(token) => request.header("Authorization", format!("Bearer {}", token.expose())),
            Auth::Basic { login, token } => {
                let pair = base64::engine::general_purpose::STANDARD.encode(format!("{login}:{}", token.expose()));
                request.header("Authorization", format!("Basic {pair}"))
            }
        }
    }

    /// Turns a response into itself, or into the error the provider reported.
    fn check(
        mut response: ureq::http::Response<ureq::Body>,
    ) -> Result<ureq::http::Response<ureq::Body>, ProviderError> {
        let status = response.status().as_u16();
        if (200..300).contains(&status) {
            return Ok(response);
        }
        let headers = response.headers().clone();
        let body = response.body_mut().read_to_string().unwrap_or_default();
        let message = error_message(&body);
        // GitHub reports an exhausted quota as 403 (GL-API-3).
        let exhausted = header(&headers, "x-ratelimit-remaining") == Some("0");
        let limited = status == 429 || (status == 403 && (exhausted || headers.contains_key("retry-after")));
        Err(match status {
            _ if limited => ProviderError::RateLimited(wait_seconds(&headers)),
            401 => ProviderError::Unauthorized,
            403 => ProviderError::Forbidden(message),
            404 => ProviderError::NotFound,
            _ => ProviderError::Failed { status, message },
        })
    }

    fn get_once<T: DeserializeOwned>(&self, path: &str, query: &[(&str, &str)]) -> Result<Answer<T>, ProviderError> {
        let url = self.url(path);
        let mut request = self.authorised(&url, self.agent.get(&url));
        for (key, value) in query {
            request = request.query(*key, *value);
        }
        let mut response = Self::check(request.call().map_err(|e| network(&e))?)?;
        let headers = response.headers().clone();
        let body = response.body_mut().read_json().map_err(|e| ProviderError::Unexpected(e.to_string()))?;
        Ok(Answer { body, headers })
    }

    /// `GET path` with query parameters, as JSON.
    pub fn get<T: DeserializeOwned>(&self, path: &str, query: &[(&str, &str)]) -> Result<T, ProviderError> {
        Ok(self.get_with_headers(path, query)?.body)
    }

    /// The same, with the answer's headers (pagination, token scopes).
    pub fn get_with_headers<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<Answer<T>, ProviderError> {
        reading(|| self.get_once(path, query))
    }

    /// A request with a JSON body (`POST`, `PUT`, `PATCH`, `DELETE`). An
    /// empty answer (204) reads as JSON `null`.
    pub fn send<B: Serialize, T: DeserializeOwned>(
        &self,
        method: &str,
        path: &str,
        body: &B,
    ) -> Result<T, ProviderError> {
        let url = self.url(path);
        let response = match method {
            "POST" => self.authorised(&url, self.agent.post(&url)).send_json(body),
            "PUT" => self.authorised(&url, self.agent.put(&url)).send_json(body),
            "PATCH" => self.authorised(&url, self.agent.patch(&url)).send_json(body),
            "DELETE" => self.authorised(&url, self.agent.delete(&url)).force_send_body().send_json(body),
            _ => return Err(ProviderError::InvalidInput("unsupported method")),
        };
        let mut response = Self::check(response.map_err(|e| network(&e))?)?;
        let text = response.body_mut().read_to_string().map_err(|e| ProviderError::Unexpected(e.to_string()))?;
        let text = if text.trim().is_empty() { "null" } else { &text };
        serde_json::from_str(text).map_err(|e| ProviderError::Unexpected(e.to_string()))
    }

    /// `DELETE path` without a body.
    pub fn delete(&self, path: &str) -> Result<(), ProviderError> {
        let url = self.url(path);
        let response = self.authorised(&url, self.agent.delete(&url)).call();
        Self::check(response.map_err(|e| network(&e))?)?;
        Ok(())
    }

    /// Raw text, e.g. a job log (GL-CI-3). Redirects are followed; the token
    /// goes to the API's origin only.
    pub fn text(&self, path: &str, limit: u64) -> Result<String, ProviderError> {
        reading(|| {
            let url = self.url(path);
            let response = self.authorised(&url, self.agent.get(&url)).call();
            let mut response = Self::check(response.map_err(|e| network(&e))?)?;
            let bytes = response
                .body_mut()
                .with_config()
                .limit(limit)
                .read_to_vec()
                .map_err(|e| ProviderError::Unexpected(e.to_string()))?;
            Ok(String::from_utf8(bytes).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned()))
        })
    }

    /// An image: its type and bytes. The token is sent only to the API's
    /// origin; other hosts (e.g. Gravatar) are asked without it. Up to 1 MiB.
    pub fn image(&self, url: &str) -> Result<(String, Vec<u8>), ProviderError> {
        let lower = url.to_ascii_lowercase();
        if !(lower.starts_with("https://") || lower.starts_with("http://"))
            || url.chars().any(|c| c.is_whitespace() || c.is_control())
        {
            return Err(ProviderError::InvalidInput("invalid image address"));
        }
        let request = self.authorised(url, self.agent.get(url));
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
            return Err(ProviderError::Unexpected("not an image".into()));
        }
        let bytes = response
            .body_mut()
            .with_config()
            .limit(MAX_IMAGE_BYTES)
            .read_to_vec()
            .map_err(|e| ProviderError::Unexpected(e.to_string()))?;
        Ok((kind, bytes))
    }
}

/// `GET` of a public address as JSON, without any account.
pub fn get_public<T: DeserializeOwned>(url: &str) -> Result<T, ProviderError> {
    let agent = agent_with(Duration::from_secs(30), url.starts_with("https://"));
    let response = agent.get(url).header("Accept", "application/json").call().map_err(|e| network(&e))?;
    Api::check(response)?.body_mut().read_json().map_err(|e| ProviderError::Unexpected(e.to_string()))
}

/// A public file to be read as it arrives, without any account. An `https`
/// address cannot redirect to an unprotected one.
pub fn download_public(url: &str, timeout: Duration, limit: u64) -> Result<impl std::io::Read + use<>, ProviderError> {
    let response = agent_with(timeout, url.starts_with("https://")).get(url).call().map_err(|e| network(&e))?;
    Ok(Api::check(response)?.into_body().into_with_config().limit(limit).reader())
}

/// `https://gitlab.com`, `gitlab.example.org`, `https://host/gitlab/` →
/// `https://gitlab.com`, `https://gitlab.example.org`, `https://host/gitlab`.
pub fn normalize_instance(url: &str) -> Result<String, ProviderError> {
    let mut url = url.trim().to_owned();
    if url.is_empty() || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(ProviderError::InvalidInput("invalid instance address"));
    }
    if !url.contains("://") {
        url = format!("https://{url}");
    }
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err(ProviderError::InvalidInput("the instance address must use https or http"));
    }
    let rest = &url[url.find("://").map_or(0, |i| i + 3)..];
    let host = rest.split('/').next().unwrap_or_default();
    if host.is_empty() || host.contains('@') {
        return Err(ProviderError::InvalidInput("invalid instance address"));
    }
    Ok(url.trim_end_matches('/').to_owned())
}

/// A path segment for a URL: `group/sub/project` → `group%2Fsub%2Fproject`.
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
        assert_eq!(normalize_instance("http://localhost:8080").unwrap(), "http://localhost:8080");
        for bad in ["", "ftp://host", "https://user:pw@host", "https://", "a b"] {
            assert!(normalize_instance(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn paths_are_encoded() {
        assert_eq!(encode_path("web/shop_site"), "web%2Fshop_site");
    }

    #[test]
    fn origins() {
        assert_eq!(origin_of("https://API.github.com/repos/a/b"), "https://api.github.com");
        assert_eq!(origin_of("http://127.0.0.1:8080"), "http://127.0.0.1:8080");
    }

    #[test]
    fn error_messages_of_every_provider() {
        assert_eq!(error_message(r#"{"message":"Bad credentials"}"#), "Bad credentials");
        assert_eq!(error_message(r#"{"type":"error","error":{"message":"No such repo"}}"#), "No such repo");
        assert_eq!(error_message(r#"{"message":{"title":["is too long"]}}"#), r#"{"title":["is too long"]}"#);
        assert_eq!(error_message("<html>"), "");
    }

    #[test]
    fn next_links() {
        let mut headers = HeaderMap::new();
        headers.insert("link", r#"<https://api.github.com/x?page=3>; rel="next", <https://api.github.com/x?page=9>; rel="last""#.parse().unwrap());
        assert!(link_has_next(&headers));
        headers.insert("link", r#"<https://api.github.com/x?page=1>; rel="prev""#.parse().unwrap());
        assert!(!link_has_next(&headers));
    }
}
