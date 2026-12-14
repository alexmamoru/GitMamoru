//! Application settings: a key/value table whose values are JSON documents.
//! The frontend owns the meaning of each key; the store only guarantees that
//! what it returns is a well-formed key with a valid JSON value.

use std::collections::HashMap;

use super::{Store, StoreError};

const MAX_KEY_LEN: usize = 64;
const MAX_VALUE_LEN: usize = 64 * 1024;

fn validate(key: &str, value: &str) -> Result<(), StoreError> {
    let key_ok = !key.is_empty()
        && key.len() <= MAX_KEY_LEN
        && key
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_'));
    if !key_ok {
        return Err(StoreError::InvalidSetting(
            "key must be 1-64 characters of a-z, 0-9, '.' or '_'",
        ));
    }
    if value.len() > MAX_VALUE_LEN {
        return Err(StoreError::InvalidSetting("value is too large"));
    }
    if serde_json::from_str::<serde_json::Value>(value).is_err() {
        return Err(StoreError::InvalidSetting("value is not valid JSON"));
    }
    Ok(())
}

impl Store {
    /// Returns every stored setting as `key -> JSON text`.
    pub fn load_settings(&self) -> Result<HashMap<String, String>, StoreError> {
        let mut stmt = self.conn.prepare("SELECT key, value FROM settings")?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Stores `value`, which must be JSON text, under `key`.
    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), StoreError> {
        validate(key, value)?;
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            (key, value),
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn set_then_load_round_trips_and_overwrites() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.load_settings().unwrap().is_empty());
        store.set_setting("theme", "\"dark\"").unwrap();
        store.set_setting("layout.left_width", "260").unwrap();
        store.set_setting("theme", "\"light\"").unwrap();
        let all = store.load_settings().unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all["theme"], "\"light\"");
        assert_eq!(all["layout.left_width"], "260");
    }

    #[test]
    fn rejects_bad_keys_and_non_json_values_without_writing() {
        let store = Store::open_in_memory().unwrap();
        let long_key = "k".repeat(65);
        for (key, value) in [
            ("", "1"),
            ("Theme", "1"),
            ("a b", "1"),
            ("a'; DROP TABLE settings; --", "1"),
            (long_key.as_str(), "1"),
            ("theme", "dark"),
            ("theme", ""),
            ("theme", "{\"a\":"),
        ] {
            assert!(
                matches!(
                    store.set_setting(key, value),
                    Err(StoreError::InvalidSetting(_))
                ),
                "accepted {key:?} = {value:?}"
            );
        }
        assert!(store.load_settings().unwrap().is_empty());
    }

    #[test]
    fn rejects_oversized_values() {
        let store = Store::open_in_memory().unwrap();
        let big = format!("\"{}\"", "x".repeat(MAX_VALUE_LEN));
        assert!(matches!(
            store.set_setting("big", &big),
            Err(StoreError::InvalidSetting(_))
        ));
    }
}
