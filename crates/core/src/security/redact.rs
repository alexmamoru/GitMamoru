//! Removes credentials from text before it is shown to the user or logged
//! (GL-SEC-4, GL-SEC-5). Remote URLs and Git error output can contain
//! passwords and access tokens, e.g. `https://user:token@host/repo.git`.

use std::borrow::Cow;

pub const MASK: &str = "***";

fn is_scheme_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')
}

fn ends_authority(c: char) -> bool {
    matches!(c, '/' | '?' | '#' | '\'' | '"' | '<' | '>' | '`') || c.is_whitespace()
}

/// Prefixes of access tokens the providers issue: GitLab's personal tokens,
/// GitHub's classic, OAuth, app and fine-grained tokens, Atlassian's API
/// tokens.
const TOKEN_PREFIXES: [&str; 9] = ["glpat-", "ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_", "ATATT", "ATCTT"];

/// Masks known access tokens anywhere in `text`, keeping their prefix so the
/// kind of token can still be told (GL-SEC-4, 5).
fn mask_tokens(text: &str) -> Cow<'_, str> {
    let is_token_char = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '=');
    let mut out = String::new();
    let mut rest = text;
    let mut changed = false;
    loop {
        let found = TOKEN_PREFIXES
            .iter()
            .filter_map(|prefix| rest.find(prefix).map(|at| (at, *prefix)))
            .filter(|(at, _)| {
                rest[..*at].chars().next_back().is_none_or(|c| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'))
            })
            .min_by_key(|(at, _)| *at);
        let Some((at, prefix)) = found else { break };
        let body_start = at + prefix.len();
        let body_len = rest[body_start..].find(|c: char| !is_token_char(c)).unwrap_or(rest.len() - body_start);
        out.push_str(&rest[..body_start]);
        // A prefix alone (e.g. in a hint "glpat-…") is not a token.
        if body_len >= 8 {
            out.push_str(MASK);
            changed = true;
        } else {
            out.push_str(&rest[body_start..body_start + body_len]);
        }
        rest = &rest[body_start + body_len..];
    }
    if !changed {
        return Cow::Borrowed(text);
    }
    out.push_str(rest);
    Cow::Owned(out)
}

/// Masks the credentials of every `scheme://userinfo@host` URL in `text`,
/// and known access tokens anywhere in it.
///
/// A password is always masked. A user name without a password is masked for
/// HTTP(S), where access tokens are commonly passed as the user name; for other
/// schemes such as `ssh://git@host` it is an ordinary account name and kept.
pub fn redact(text: &str) -> Cow<'_, str> {
    match redact_urls(text) {
        Cow::Borrowed(text) => mask_tokens(text),
        Cow::Owned(text) => Cow::Owned(mask_tokens(&text).into_owned()),
    }
}

fn redact_urls(text: &str) -> Cow<'_, str> {
    if !text.contains("://") {
        return Cow::Borrowed(text);
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    let mut changed = false;

    while let Some(pos) = rest.find("://") {
        let scheme_start =
            rest[..pos].char_indices().rev().find(|(_, c)| !is_scheme_char(*c)).map_or(0, |(i, c)| i + c.len_utf8());
        let scheme = rest[scheme_start..pos].to_ascii_lowercase();
        let after = &rest[pos + 3..];
        let end = after.find(ends_authority).unwrap_or(after.len());
        let authority = &after[..end];

        out.push_str(&rest[..pos + 3]);
        match authority.rfind('@') {
            Some(at) => {
                let userinfo = &authority[..at];
                let masked = match userinfo.split_once(':') {
                    Some((user, _)) => Cow::Owned(format!("{user}:{MASK}")),
                    None if scheme == "http" || scheme == "https" => Cow::Borrowed(MASK),
                    None => Cow::Borrowed(userinfo),
                };
                changed |= masked != userinfo;
                out.push_str(&masked);
                out.push_str(&authority[at..]);
            }
            None => out.push_str(authority),
        }
        rest = &after[end..];
    }
    out.push_str(rest);

    if changed { Cow::Owned(out) } else { Cow::Borrowed(text) }
}

/// Redacts a Git configuration value. Keys that commonly hold secrets are
/// masked completely; other values have URL credentials masked.
pub fn redact_config_value<'a>(key: &str, value: &'a str) -> Cow<'a, str> {
    let key = key.to_ascii_lowercase();
    let secret_key = key.ends_with("extraheader")
        || ["password", "token", "secret", "passphrase"].iter().any(|word| key.contains(word));
    if secret_key { Cow::Borrowed(MASK) } else { redact(value) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_tokens_of_every_provider() {
        assert_eq!(redact("token glpat-AbCdEf123456789 refused"), "token glpat-*** refused");
        assert_eq!(redact("Bearer ghp_0123456789abcdefABCDEF0123456789abcd."), "Bearer ghp_***.");
        assert_eq!(redact("github_pat_11ABCDEFG0_xyzXYZ0123456789"), "github_pat_***");
        assert_eq!(redact("pw=ATATT3xFfGF0abcdefghijklmnop=1234"), "pw=ATATT***");
        // A prefix alone, or inside a longer word, is left.
        assert_eq!(redact("placeholder glpat-… here"), "placeholder glpat-… here");
        assert_eq!(redact("myghp_notatoken"), "myghp_notatoken");
    }

    #[test]
    fn masks_passwords_in_any_scheme() {
        assert_eq!(
            redact("git clone https://ext-token-master:RjtqABC@code.example.fr/a/b.git"),
            "git clone https://ext-token-master:***@code.example.fr/a/b.git"
        );
        assert_eq!(redact("ssh://git:pw@host:22/x"), "ssh://git:***@host:22/x");
    }

    #[test]
    fn masks_token_only_userinfo_for_http_but_keeps_ssh_user() {
        assert_eq!(redact("https://glpat-xyz@gitlab.com/g/p.git"), "https://***@gitlab.com/g/p.git");
        assert_eq!(redact("ssh://git@gitlab.com/g/p.git"), "ssh://git@gitlab.com/g/p.git");
    }

    #[test]
    fn leaves_text_without_credentials_untouched() {
        for text in [
            "plain text",
            "https://gitlab.com/g/p.git",
            "git@github.com:org/repo.git",
            "https://host/path/user@example",
            "",
        ] {
            assert!(matches!(redact(text), Cow::Borrowed(_)), "{text}");
        }
    }

    #[test]
    fn handles_several_urls_quotes_and_unicode() {
        let text = "fatal: unable to access 'https://u:p@h/x/': é http://a:b@c and https://d:e@f";
        assert_eq!(redact(text), "fatal: unable to access 'https://u:***@h/x/': é http://a:***@c and https://d:***@f");
        assert_eq!(redact("ünïcode→https://u:p@h"), "ünïcode→https://u:***@h");
    }

    #[test]
    fn uses_the_last_at_sign_of_the_authority() {
        assert_eq!(redact("https://user@corp:p@ss@host/r"), "https://user@corp:***@host/r");
    }

    #[test]
    fn config_values() {
        assert_eq!(redact_config_value("http.https://h/.extraHeader", "AUTHORIZATION: bearer x"), MASK);
        assert_eq!(redact_config_value("gitlab.token", "abc"), MASK);
        assert_eq!(redact_config_value("remote.o.url", "https://u:p@h/r"), "https://u:***@h/r");
        assert_eq!(redact_config_value("user.name", "Ann"), "Ann");
    }
}
