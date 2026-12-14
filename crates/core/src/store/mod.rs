//! SQLite storage for application metadata: known repositories, groups, open
//! tabs and settings. Git stays the source of truth for repository data.

mod settings;

use std::path::Path;

use rusqlite::Connection;

/// Schema migrations in order. A migration is never edited after release;
/// changes go into a new file. `PRAGMA user_version` records how many ran.
const MIGRATIONS: &[&str] = &[include_str!("migrations/0001_initial.sql")];

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("database schema version {found} is newer than the supported version {supported}")]
    NewerSchema { found: u32, supported: u32 },
    #[error("invalid setting: {0}")]
    InvalidSetting(&'static str),
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
}

pub struct Store {
    conn: Connection,
}

impl Store {
    /// Opens the database at `path`, creating it if needed, and applies
    /// pending migrations.
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        let conn = Connection::open(path)?;
        // WAL keeps the database consistent if the process is killed mid-write.
        conn.pragma_update(None, "journal_mode", "WAL")?;
        Self::init(conn)
    }

    pub fn open_in_memory() -> Result<Self, StoreError> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(mut conn: Connection) -> Result<Self, StoreError> {
        conn.pragma_update(None, "foreign_keys", true)?;
        migrate(&mut conn, MIGRATIONS)?;
        Ok(Self { conn })
    }

    pub fn schema_version(&self) -> Result<u32, StoreError> {
        Ok(user_version(&self.conn)?)
    }
}

fn user_version(conn: &Connection) -> rusqlite::Result<u32> {
    conn.pragma_query_value(None, "user_version", |row| row.get(0))
}

fn migrate(conn: &mut Connection, migrations: &[&str]) -> Result<(), StoreError> {
    let current = user_version(conn)?;
    let supported = migrations.len() as u32;
    if current > supported {
        // A newer application wrote this file. Leave it untouched.
        return Err(StoreError::NewerSchema {
            found: current,
            supported,
        });
    }
    for (index, sql) in migrations.iter().enumerate().skip(current as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", index as u32 + 1)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table_names(store: &Store) -> Vec<String> {
        let mut stmt = store
            .conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .unwrap();
        stmt.query_map([], |row| row.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    #[test]
    fn fresh_database_gets_the_full_schema() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.schema_version().unwrap(), MIGRATIONS.len() as u32);
        assert_eq!(
            table_names(&store),
            [
                "open_tabs",
                "repo_groups",
                "repo_settings",
                "repositories",
                "settings"
            ]
        );
    }

    #[test]
    fn reopening_keeps_data_and_does_not_rerun_migrations() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        {
            let store = Store::open(&path).unwrap();
            store
                .conn
                .execute(
                    "INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')",
                    [],
                )
                .unwrap();
        }
        let store = Store::open(&path).unwrap();
        let value: String = store
            .conn
            .query_row("SELECT value FROM settings WHERE key = 'theme'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(value, "\"dark\"");
    }

    #[test]
    fn database_from_a_newer_version_is_rejected_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        {
            let conn = Connection::open(&path).unwrap();
            conn.pragma_update(None, "user_version", 99).unwrap();
        }
        assert!(matches!(
            Store::open(&path),
            Err(StoreError::NewerSchema { found: 99, .. })
        ));
        let conn = Connection::open(&path).unwrap();
        assert_eq!(user_version(&conn).unwrap(), 99);
    }

    #[test]
    fn a_failing_migration_leaves_the_previous_version_in_place() {
        let mut conn = Connection::open_in_memory().unwrap();
        let result = migrate(
            &mut conn,
            &["CREATE TABLE a (id INTEGER);", "CREATE TABLE b (; "],
        );
        assert!(result.is_err());
        assert_eq!(user_version(&conn).unwrap(), 1);
    }

    #[test]
    fn removing_a_repository_cascades_and_ungroups() {
        let store = Store::open_in_memory().unwrap();
        store
            .conn
            .execute_batch(
                "INSERT INTO repo_groups (id, name) VALUES (1, 'work');
                 INSERT INTO repositories (id, path, group_id, added_at) VALUES (1, '/r', 1, 0);
                 INSERT INTO open_tabs (position, repository_id) VALUES (0, 1);
                 INSERT INTO repo_settings (repository_id, key, value) VALUES (1, 'k', '1');
                 DELETE FROM repo_groups WHERE id = 1;",
            )
            .unwrap();
        let group: Option<i64> = store
            .conn
            .query_row("SELECT group_id FROM repositories WHERE id = 1", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(group, None);

        store
            .conn
            .execute("DELETE FROM repositories WHERE id = 1", [])
            .unwrap();
        let left: i64 = store
            .conn
            .query_row(
                "SELECT (SELECT count(*) FROM open_tabs) + (SELECT count(*) FROM repo_settings)",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0);
    }
}
