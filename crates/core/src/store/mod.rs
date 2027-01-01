//! SQLite storage for application metadata: known repositories, groups, open
//! tabs and settings. Git stays the source of truth for repository data.

pub mod accounts;
pub mod profiles;
pub mod repositories;
mod settings;

use std::path::{Path, PathBuf};

use rusqlite::{Connection, ErrorCode};

/// Schema migrations in order. A migration is never edited after release;
/// changes go into a new file. `PRAGMA user_version` records how many ran.
const MIGRATIONS: &[&str] = &[
    include_str!("migrations/0001_initial.sql"),
    include_str!("migrations/0002_providers.sql"),
    include_str!("migrations/0003_account_login.sql"),
    include_str!("migrations/0004_profiles.sql"),
];

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("database schema version {found} is newer than the supported version {supported}")]
    NewerSchema { found: u32, supported: u32 },
    #[error("invalid setting: {0}")]
    InvalidSetting(&'static str),
    #[error("the name is already used")]
    NameTaken,
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
}

pub struct Store {
    conn: Connection,
    /// Where the previous database was put because it was damaged.
    set_aside: Option<PathBuf>,
}

impl Store {
    /// Opens the database at `path`, creating it if needed, and applies
    /// pending migrations.
    /// A damaged file is renamed and a new one started: without a database
    /// the application cannot be used at all.
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        match Self::open_file(path) {
            Err(StoreError::Sqlite(error)) if is_damaged(&error) => {
                let aside = set_aside(path).ok_or(error)?;
                let mut store = Self::open_file(path)?;
                store.set_aside = Some(aside);
                Ok(store)
            }
            opened => opened,
        }
    }

    /// The damaged database replaced by a new one when this one was opened.
    pub fn damaged(&self) -> Option<&Path> {
        self.set_aside.as_deref()
    }

    fn open_file(path: &Path) -> Result<Self, StoreError> {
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
        // Damage further inside the file; takes a few milliseconds.
        let check: String = conn.query_row("PRAGMA quick_check(1)", [], |row| row.get(0))?;
        if check != "ok" {
            let damaged = rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CORRUPT);
            return Err(rusqlite::Error::SqliteFailure(damaged, Some(check)).into());
        }
        Ok(Self { conn, set_aside: None })
    }

    pub fn schema_version(&self) -> Result<u32, StoreError> {
        Ok(user_version(&self.conn)?)
    }
}

fn is_damaged(error: &rusqlite::Error) -> bool {
    matches!(error.sqlite_error_code(), Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase))
}

/// Renames the database with its journal, which belongs to it alone.
fn set_aside(path: &Path) -> Option<PathBuf> {
    let with = |base: &Path, end: &str| {
        let mut name = base.as_os_str().to_owned();
        name.push(end);
        PathBuf::from(name)
    };
    let target = (1..1000).map(|n| with(path, &format!(".damaged-{n}"))).find(|p| !p.exists())?;
    std::fs::rename(path, &target).ok()?;
    for end in ["-wal", "-shm"] {
        let _ = std::fs::rename(with(path, end), with(&target, end));
    }
    Some(target)
}

fn user_version(conn: &Connection) -> rusqlite::Result<u32> {
    conn.pragma_query_value(None, "user_version", |row| row.get(0))
}

fn migrate(conn: &mut Connection, migrations: &[&str]) -> Result<(), StoreError> {
    let current = user_version(conn)?;
    let supported = migrations.len() as u32;
    if current > supported {
        // A newer application wrote this file. Leave it untouched.
        return Err(StoreError::NewerSchema { found: current, supported });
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
        let mut stmt = store.conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").unwrap();
        stmt.query_map([], |row| row.get(0)).unwrap().map(Result::unwrap).collect()
    }

    #[test]
    fn fresh_database_gets_the_full_schema() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.schema_version().unwrap(), MIGRATIONS.len() as u32);
        assert_eq!(
            table_names(&store),
            [
                "profile_accounts",
                "profile_groups",
                "profile_repositories",
                "profile_tabs",
                "profiles",
                "provider_accounts",
                "repo_provider_links",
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
            store.conn.execute("INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')", []).unwrap();
        }
        let store = Store::open(&path).unwrap();
        let value: String =
            store.conn.query_row("SELECT value FROM settings WHERE key = 'theme'", [], |r| r.get(0)).unwrap();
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
        assert!(matches!(Store::open(&path), Err(StoreError::NewerSchema { found: 99, .. })));
        let conn = Connection::open(&path).unwrap();
        assert_eq!(user_version(&conn).unwrap(), 99);
    }

    #[test]
    fn a_damaged_database_is_set_aside() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        std::fs::write(&path, "no database at all, but something somebody may want to look at").unwrap();
        let store = Store::open(&path).unwrap();
        let aside = store.damaged().unwrap().to_owned();
        assert!(std::fs::read_to_string(&aside).unwrap().starts_with("no database"));
        drop(store);
        assert_eq!(Store::open(&path).unwrap().damaged(), None);

        // Half a file: its header is fine.
        drop(Store::open(&path).unwrap());
        let whole = std::fs::read(&path).unwrap();
        std::fs::write(&path, &whole[..whole.len() / 2]).unwrap();
        assert_ne!(Store::open(&path).unwrap().damaged(), None);
    }

    #[test]
    fn a_failing_migration_leaves_the_previous_version_in_place() {
        let mut conn = Connection::open_in_memory().unwrap();
        let result = migrate(&mut conn, &["CREATE TABLE a (id INTEGER);", "CREATE TABLE b (; "]);
        assert!(result.is_err());
        assert_eq!(user_version(&conn).unwrap(), 1);
    }

    #[test]
    fn data_of_earlier_versions_goes_to_the_first_profile() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", true).unwrap();
        migrate(&mut conn, &MIGRATIONS[..3]).unwrap();
        conn.execute_batch(
            "INSERT INTO repo_groups (id, name, position) VALUES (7, 'Work', 1);
             INSERT INTO repositories (id, path, is_favorite, group_id, added_at, last_opened_at)
               VALUES (1, '/a', 1, 7, 0, 5), (2, '/b', 0, NULL, 0, 6);
             INSERT INTO open_tabs (position, repository_id, is_active) VALUES (0, 2, 0), (1, 1, 1);
             INSERT INTO repo_settings (repository_id, key, value) VALUES (1, 'k', '1');
             INSERT INTO provider_accounts (id, provider, instance_url, user_id, username, secret_ref, created_at)
               VALUES (3, 'gitlab', 'https://gitlab.com', '42', 'ann', 'ref', 0);",
        )
        .unwrap();
        let store = Store::init(conn).unwrap();
        let listed = store.list_repositories(1).unwrap();
        assert_eq!(listed.iter().map(|r| r.path.as_str()).collect::<Vec<_>>(), ["/b", "/a"]);
        assert!(listed[1].favorite);
        assert_eq!((listed[1].group_id, listed[1].last_opened_at), (Some(7), Some(5)));
        assert_eq!(store.list_groups(1).unwrap()[0].name, "Work");
        let tabs = store.load_open_tabs(1).unwrap();
        assert_eq!(tabs.iter().map(|t| (t.repository.id, t.active)).collect::<Vec<_>>(), [(2, false), (1, true)]);
        assert_eq!(store.list_accounts(1).unwrap()[0].id, 3);
        let kept: i64 = store.conn.query_row("SELECT count(*) FROM repo_settings", [], |r| r.get(0)).unwrap();
        assert_eq!(kept, 1);
        // The changed tables still take new data and cascade.
        let c = store.remember_repository(1, "/c", 9).unwrap();
        store.forget_repository(1, 1).unwrap();
        let left: i64 = store.conn.query_row("SELECT count(*) FROM repo_settings", [], |r| r.get(0)).unwrap();
        assert_eq!((left, c.group_id), (0, None));
    }
}
