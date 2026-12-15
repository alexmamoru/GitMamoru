//! GitLab API objects, as far as the application uses them.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct GitlabUser {
    #[ts(type = "number")]
    pub id: u64,
    pub username: String,
    pub name: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub web_url: Option<String>,
}

/// `GET /personal_access_tokens/self` (GitLab 15.5 and later).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct TokenInfo {
    pub name: String,
    #[serde(default)]
    pub scopes: Vec<String>,
    /// `YYYY-MM-DD`, or none for a token that does not expire.
    #[serde(default)]
    pub expires_at: Option<String>,
    #[serde(default)]
    pub active: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_gitlab_fields_and_sends_camel_case() {
        let user: GitlabUser = serde_json::from_str(
            r#"{"id":7,"username":"ann","name":"Ann","avatar_url":"https://a/x.png","web_url":"https://g/ann","state":"active"}"#,
        )
        .unwrap();
        assert_eq!(user.avatar_url.as_deref(), Some("https://a/x.png"));
        let json = serde_json::to_string(&user).unwrap();
        assert!(json.contains("\"avatarUrl\"") && json.contains("\"webUrl\""), "{json}");
    }
}
