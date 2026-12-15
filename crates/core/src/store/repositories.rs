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

const COLUMNS: &str = "id, path, display_name, last_opened_at, is_favorite, group_id";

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
    /// Adds the repository to the dashboard, or marks it as just opened.
    pub fn remember_repository(&self, path: &str, now: i64) -> Result<RepositoryRecord, StoreError> {
        let sql = format!(
            "INSERT INTO repositories (path, added_at, last_opened_at) VALUES (?1, ?2, ?2)
             ON CONFLICT (path) DO UPDATE SET last_opened_at = excluded.last_opened_at
             RETURNING {COLUMNS}"
        );
        Ok(self.conn.query_row(&sql, (path, now), record)?)
    }

    /// Most recently opened first.
    pub fn list_repositories(&self) -> Result<Vec<RepositoryRecord>, StoreError> {
        let sql = format!("SELECT {COLUMNS} FROM repositories ORDER BY last_opened_at DESC NULLS LAST, id");
        let mut stmt = self.conn.prepare(&sql)?;
        Ok(stmt.query_map([], record)?.collect::<Result<_, _>>()?)
    }

    pub fn repository(&self, id: i64) -> Result<Option<RepositoryRecord>, StoreError> {
        let sql = format!("SELECT {COLUMNS} FROM repositories WHERE id = ?1");
        Ok(self.conn.query_row(&sql, [id], record).optional()?)
    }

    /// Removes the repository from the dashboard. Files on disk are not touched.
    pub fn forget_repository(&self, id: i64) -> Result<bool, StoreError> {
        Ok(self.conn.execute("DELETE FROM repositories WHERE id = ?1", [id])? > 0)
    }

    pub fn set_favorite(&self, id: i64, favorite: bool) -> Result<(), StoreError> {
        self.conn.execute("UPDATE repositories SET is_favorite = ?2 WHERE id = ?1", (id, favorite))?;
        Ok(())
    }

    /// Puts the repository in a group, or in none.
    pub fn set_group(&self, id: i64, group: Option<i64>) -> Result<(), StoreError> {
        self.conn.execute("UPDATE repositories SET group_id = ?2 WHERE id = ?1", (id, group))?;
        Ok(())
    }

    /// Groups in their order.
    pub fn list_groups(&self) -> Result<Vec<RepoGroup>, StoreError> {
        let mut stmt = self.conn.prepare("SELECT id, name FROM repo_groups ORDER BY position, name")?;
        let rows = stmt.query_map([], |row| Ok(RepoGroup { id: row.get(0)?, name: row.get(1)? }))?;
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
    pub fn create_group(&self, name: &str) -> Result<RepoGroup, StoreError> {
        let name = Self::group_name(name)?;
        self.conn.execute(
            "INSERT INTO repo_groups (name, position)
             SELECT ?1, COALESCE(MAX(position), 0) + 1 FROM repo_groups WHERE true
             ON CONFLICT (name) DO NOTHING",
            [name],
        )?;
        Ok(self.conn.query_row("SELECT id, name FROM repo_groups WHERE name = ?1", [name], |row| {
            Ok(RepoGroup { id: row.get(0)?, name: row.get(1)? })
        })?)
    }

    pub fn rename_group(&self, id: i64, name: &str) -> Result<(), StoreError> {
        let name = Self::group_name(name)?;
        self.conn.execute("UPDATE repo_groups SET name = ?2 WHERE id = ?1", (id, name))?;
        Ok(())
    }

    /// Deletes the group; its repositories stay, without a group.
    pub fn delete_group(&self, id: i64) -> Result<(), StoreError> {
        self.conn.execute("DELETE FROM repo_groups WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Replaces the saved tab list. Unknown repository ids are skipped.
    pub fn save_open_tabs(&self, repository_ids: &[i64], active: Option<i64>) -> Result<(), StoreError> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM open_tabs", [])?;
        let mut position = 0_i64;
        for id in repository_ids {
            let inserted = tx.execute(
                "INSERT OR IGNORE INTO open_tabs (position, repository_id, is_active)
                 SELECT ?1, id, ?3 FROM repositories WHERE id = ?2",
                (position, id, Some(*id) == active),
            )?;
            position += i64::try_from(inserted).unwrap_or(0);
        }
        tx.commit()?;
        Ok(())
    }

    pub fn load_open_tabs(&self) -> Result<Vec<OpenTab>, StoreError> {
        let sql = "SELECT r.id, r.path, r.display_name, r.last_opened_at, r.is_favorite, r.group_id, t.is_active
                   FROM open_tabs t JOIN repositories r ON r.id = t.repository_id ORDER BY t.position";
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt.query_map([], |row| Ok(OpenTab { repository: record(row)?, active: row.get(6)? }))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remember_inserts_then_updates_last_opened() {
        let store = Store::open_in_memory().unwrap();
        let first = store.remember_repository("/work/alpha", 100).unwrap();
        assert_eq!(first.name, "alpha");
        assert_eq!(first.last_opened_at, Some(100));
        let again = store.remember_repository("/work/alpha", 200).unwrap();
        assert_eq!(again.id, first.id);
        assert_eq!(again.last_opened_at, Some(200));
        assert_eq!(store.list_repositories().unwrap().len(), 1);
    }

    #[test]
    fn lists_most_recent_first_and_forgets() {
        let store = Store::open_in_memory().unwrap();
        let a = store.remember_repository("/a", 1).unwrap();
        let b = store.remember_repository("/b", 3).unwrap();
        store.remember_repository("/c", 2).unwrap();
        let paths: Vec<_> = store.list_repositories().unwrap().into_iter().map(|r| r.path).collect();
        assert_eq!(paths, ["/b", "/c", "/a"]);
        assert!(store.forget_repository(b.id).unwrap());
        assert!(!store.forget_repository(b.id).unwrap());
        assert_eq!(store.repository(a.id).unwrap().unwrap().path, "/a");
        assert_eq!(store.repository(b.id).unwrap(), None);
    }

    #[test]
    fn favorites_and_groups() {
        let store = Store::open_in_memory().unwrap();
        let a = store.remember_repository("/a", 1).unwrap();
        assert!(!a.favorite && a.group_id.is_none());
        store.set_favorite(a.id, true).unwrap();
        let work = store.create_group(" Work ").unwrap();
        assert_eq!(work.name, "Work");
        assert_eq!(store.create_group("Work").unwrap().id, work.id, "same name, same group");
        let other = store.create_group("Other").unwrap();
        store.set_group(a.id, Some(work.id)).unwrap();
        let a = store.repository(a.id).unwrap().unwrap();
        assert!(a.favorite);
        assert_eq!(a.group_id, Some(work.id));
        let names: Vec<_> = store.list_groups().unwrap().into_iter().map(|g| g.name).collect();
        assert_eq!(names, ["Work", "Other"]);
        store.rename_group(other.id, "Personal").unwrap();
        assert!(store.create_group("  ").is_err());
        store.delete_group(work.id).unwrap();
        assert_eq!(store.repository(a.id).unwrap().unwrap().group_id, None, "the repository stays");
        // A forgotten tab keeps working with the new columns.
        store.save_open_tabs(&[a.id], Some(a.id)).unwrap();
        assert!(store.load_open_tabs().unwrap()[0].repository.favorite);
    }

    #[test]
    fn open_tabs_round_trip_and_follow_forgotten_repositories() {
        let store = Store::open_in_memory().unwrap();
        let a = store.remember_repository("/a", 1).unwrap();
        let b = store.remember_repository("/b", 2).unwrap();
        store.save_open_tabs(&[b.id, 999, a.id], Some(a.id)).unwrap();
        let tabs = store.load_open_tabs().unwrap();
        let summary: Vec<_> = tabs.iter().map(|t| (t.repository.path.as_str(), t.active)).collect();
        assert_eq!(summary, [("/b", false), ("/a", true)]);

        store.forget_repository(b.id).unwrap();
        assert_eq!(store.load_open_tabs().unwrap().len(), 1);
        store.save_open_tabs(&[], None).unwrap();
        assert!(store.load_open_tabs().unwrap().is_empty());
    }
}
