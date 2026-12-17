//! Repositories known to the dashboard and the tabs open at exit (DASH-1, DASH-7).

use std::path::Path;

use rusqlite::{OptionalExtension, Row};
use serde::Serialize;
use ts_rs::TS;

use super::{Store, StoreError};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepositoryRecord {
    #[ts(type = "number")]
    pub id: i64,
    /// Canonical root path of the repository.
    pub path: String,
    pub name: String,
    /// Unix seconds.
    #[ts(type = "number | null")]
    pub last_opened_at: Option<i64>,
    /// Shown first on the dashboard (DASH-2).
    pub favorite: bool,
    /// The dashboard group it belongs to (DASH-3).
    #[ts(type = "number | null")]
    pub group_id: Option<i64>,
}

/// A named group of repositories on the dashboard (DASH-3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepoGroup {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct OpenTab {
    pub repository: RepositoryRecord,
    pub active: bool,
}

const COLUMNS: &str = "r.id, r.path, r.display_name, p.last_opened_at, p.is_favorite, p.group_id";
const TABLES: &str = "repositories r JOIN profile_repositories p ON p.repository_id = r.id";

/// Removes repositories no profile lists any more.
pub(super) const DELETE_UNUSED: &str =
    "DELETE FROM repositories WHERE id NOT IN (SELECT repository_id FROM profile_repositories)";

fn record(row: &Row<'_>) -> rusqlite::Result<RepositoryRecord> {
    let path: String = row.get(1)?;
    let display_name: Option<String> = row.get(2)?;
    let name = display_name.unwrap_or_else(|| {
        Path::new(&path).file_name().map_or_else(|| path.clone(), |n| n.to_string_lossy().into_owned())
    });
    Ok(RepositoryRecord {
        id: row.get(0)?,
        path,
        name,
        last_opened_at: row.get(3)?,
        favorite: row.get(4)?,
        group_id: row.get(5)?,
    })
}

impl Store {
    /// Adds the repository to the profile's dashboard, or marks it as just opened.
    pub fn remember_repository(&self, profile: i64, path: &str, now: i64) -> Result<RepositoryRecord, StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO repositories (path, added_at) VALUES (?1, ?2) ON CONFLICT (path) DO NOTHING",
            (path, now),
        )?;
        tx.execute(
            "INSERT INTO profile_repositories (profile_id, repository_id, last_opened_at)
             SELECT ?1, id, ?3 FROM repositories WHERE path = ?2
             ON CONFLICT (profile_id, repository_id) DO UPDATE SET last_opened_at = excluded.last_opened_at",
            (profile, path, now),
        )?;
        let sql = format!("SELECT {COLUMNS} FROM {TABLES} WHERE p.profile_id = ?1 AND r.path = ?2");
        let found = tx.query_row(&sql, (profile, path), record)?;
        tx.commit()?;
        Ok(found)
    }

    /// The profile's repositories, most recently opened first.
    pub fn list_repositories(&self, profile: i64) -> Result<Vec<RepositoryRecord>, StoreError> {
        let sql = format!(
            "SELECT {COLUMNS} FROM {TABLES} WHERE p.profile_id = ?1 ORDER BY p.last_opened_at DESC NULLS LAST, r.id"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        Ok(stmt.query_map([profile], record)?.collect::<Result<_, _>>()?)
    }

    pub fn repository(&self, profile: i64, id: i64) -> Result<Option<RepositoryRecord>, StoreError> {
        let sql = format!("SELECT {COLUMNS} FROM {TABLES} WHERE p.profile_id = ?1 AND r.id = ?2");
        Ok(self.conn.query_row(&sql, (profile, id), record).optional()?)
    }

    /// Removes the repository from the profile's dashboard. Files on disk are not touched.
    pub fn forget_repository(&self, profile: i64, id: i64) -> Result<bool, StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        let removed =
            tx.execute("DELETE FROM profile_repositories WHERE profile_id = ?1 AND repository_id = ?2", (profile, id))?;
        tx.execute(DELETE_UNUSED, [])?;
        tx.commit()?;
        Ok(removed > 0)
    }

    /// Takes repositories out of the recent ones; they stay on the dashboard.
    pub fn clear_recent(&self, profile: i64, ids: &[i64]) -> Result<(), StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        for id in ids {
            tx.execute(
                "UPDATE profile_repositories SET last_opened_at = NULL WHERE profile_id = ?1 AND repository_id = ?2",
                (profile, id),
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn set_favorite(&self, profile: i64, id: i64, favorite: bool) -> Result<(), StoreError> {
        self.conn.execute(
            "UPDATE profile_repositories SET is_favorite = ?3 WHERE profile_id = ?1 AND repository_id = ?2",
            (profile, id, favorite),
        )?;
        Ok(())
    }

    /// Puts the repository in one of the profile's groups, or in none.
    pub fn set_group(&self, profile: i64, id: i64, group: Option<i64>) -> Result<(), StoreError> {
        self.conn.execute(
            "UPDATE profile_repositories
             SET group_id = (SELECT id FROM profile_groups WHERE id = ?3 AND profile_id = ?1)
             WHERE profile_id = ?1 AND repository_id = ?2",
            (profile, id, group),
        )?;
        Ok(())
    }

    /// The profile's groups in their order.
    pub fn list_groups(&self, profile: i64) -> Result<Vec<RepoGroup>, StoreError> {
        let mut stmt =
            self.conn.prepare("SELECT id, name FROM profile_groups WHERE profile_id = ?1 ORDER BY position, name")?;
        let rows = stmt.query_map([profile], |row| Ok(RepoGroup { id: row.get(0)?, name: row.get(1)? }))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn group_name(name: &str) -> Result<&str, StoreError> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 100 || name.chars().any(char::is_control) {
            return Err(StoreError::InvalidSetting("invalid group name"));
        }
        Ok(name)
    }

    /// Creates a group, or returns the one that already has this name.
    pub fn create_group(&self, profile: i64, name: &str) -> Result<RepoGroup, StoreError> {
        let name = Self::group_name(name)?;
        self.conn.execute(
            "INSERT INTO profile_groups (profile_id, name, position)
             SELECT ?1, ?2, COALESCE(MAX(position), 0) + 1 FROM profile_groups WHERE profile_id = ?1
             ON CONFLICT (profile_id, name) DO NOTHING",
            (profile, name),
        )?;
        Ok(self.conn.query_row(
            "SELECT id, name FROM profile_groups WHERE profile_id = ?1 AND name = ?2",
            (profile, name),
            |row| Ok(RepoGroup { id: row.get(0)?, name: row.get(1)? }),
        )?)
    }

    pub fn rename_group(&self, id: i64, name: &str) -> Result<(), StoreError> {
        let name = Self::group_name(name)?;
        self.conn.execute("UPDATE profile_groups SET name = ?2 WHERE id = ?1", (id, name))?;
        Ok(())
    }

    /// Deletes the group; its repositories stay, without a group.
    pub fn delete_group(&self, id: i64) -> Result<(), StoreError> {
        self.conn.execute("DELETE FROM profile_groups WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Replaces the profile's saved tabs. Repositories it does not list are skipped.
    pub fn save_open_tabs(&self, profile: i64, repository_ids: &[i64], active: Option<i64>) -> Result<(), StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM profile_tabs WHERE profile_id = ?1", [profile])?;
        let mut position = 0_i64;
        for id in repository_ids {
            let inserted = tx.execute(
                "INSERT OR IGNORE INTO profile_tabs (profile_id, position, repository_id, is_active)
                 SELECT ?1, ?2, repository_id, ?4 FROM profile_repositories
                 WHERE profile_id = ?1 AND repository_id = ?3",
                (profile, position, id, Some(*id) == active),
            )?;
            position += i64::try_from(inserted).unwrap_or(0);
        }
        tx.commit()?;
        Ok(())
    }

    pub fn load_open_tabs(&self, profile: i64) -> Result<Vec<OpenTab>, StoreError> {
        let sql = format!(
            "SELECT {COLUMNS}, t.is_active FROM {TABLES}
             JOIN profile_tabs t ON t.repository_id = r.id AND t.profile_id = p.profile_id
             WHERE p.profile_id = ?1 ORDER BY t.position"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map([profile], |row| Ok(OpenTab { repository: record(row)?, active: row.get(6)? }))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remember_inserts_then_updates_last_opened() {
        let store = Store::open_in_memory().unwrap();
        let first = store.remember_repository(1, "/work/alpha", 100).unwrap();
        assert_eq!(first.name, "alpha");
        assert_eq!(first.last_opened_at, Some(100));
        let again = store.remember_repository(1, "/work/alpha", 200).unwrap();
        assert_eq!(again.id, first.id);
        assert_eq!(again.last_opened_at, Some(200));
        assert_eq!(store.list_repositories(1).unwrap().len(), 1);
    }

    #[test]
    fn lists_most_recent_first_and_forgets() {
        let store = Store::open_in_memory().unwrap();
        let a = store.remember_repository(1, "/a", 1).unwrap();
        let b = store.remember_repository(1, "/b", 3).unwrap();
        store.remember_repository(1, "/c", 2).unwrap();
        let paths: Vec<_> = store.list_repositories(1).unwrap().into_iter().map(|r| r.path).collect();
        assert_eq!(paths, ["/b", "/c", "/a"]);
        assert!(store.forget_repository(1, b.id).unwrap());
        assert!(!store.forget_repository(1, b.id).unwrap());
        store.clear_recent(1, &[a.id]).unwrap();
        assert_eq!(store.repository(1, a.id).unwrap().unwrap().last_opened_at, None);
        assert_eq!(store.repository(1, a.id).unwrap().unwrap().path, "/a");
        assert_eq!(store.repository(1, b.id).unwrap(), None);
    }

    #[test]
    fn favorites_and_groups() {
        let store = Store::open_in_memory().unwrap();
        let a = store.remember_repository(1, "/a", 1).unwrap();
        assert!(!a.favorite && a.group_id.is_none());
        store.set_favorite(1, a.id, true).unwrap();
        let work = store.create_group(1, " Work ").unwrap();
        assert_eq!(work.name, "Work");
        assert_eq!(store.create_group(1, "Work").unwrap().id, work.id, "same name, same group");
        let other = store.create_group(1, "Other").unwrap();
        store.set_group(1, a.id, Some(work.id)).unwrap();
        let a = store.repository(1, a.id).unwrap().unwrap();
        assert!(a.favorite);
        assert_eq!(a.group_id, Some(work.id));
        let names: Vec<_> = store.list_groups(1).unwrap().into_iter().map(|g| g.name).collect();
        assert_eq!(names, ["Work", "Other"]);
        store.rename_group(other.id, "Personal").unwrap();
        assert!(store.create_group(1, "  ").is_err());
        store.delete_group(work.id).unwrap();
        assert_eq!(store.repository(1, a.id).unwrap().unwrap().group_id, None, "the repository stays");
        // A forgotten tab keeps working with the new columns.
        store.save_open_tabs(1, &[a.id], Some(a.id)).unwrap();
        assert!(store.load_open_tabs(1).unwrap()[0].repository.favorite);
    }

    #[test]
    fn open_tabs_round_trip_and_follow_forgotten_repositories() {
        let store = Store::open_in_memory().unwrap();
        let a = store.remember_repository(1, "/a", 1).unwrap();
        let b = store.remember_repository(1, "/b", 2).unwrap();
        store.save_open_tabs(1, &[b.id, 999, a.id], Some(a.id)).unwrap();
        let tabs = store.load_open_tabs(1).unwrap();
        let summary: Vec<_> = tabs.iter().map(|t| (t.repository.path.as_str(), t.active)).collect();
        assert_eq!(summary, [("/b", false), ("/a", true)]);

        store.forget_repository(1, b.id).unwrap();
        assert_eq!(store.load_open_tabs(1).unwrap().len(), 1);
        store.save_open_tabs(1, &[], None).unwrap();
        assert!(store.load_open_tabs(1).unwrap().is_empty());
    }
}
