//! Profiles (PROF-1..7): separate tabs, dashboards and accounts, each with an
//! optional commit identity and SSH key. Only the key's path is stored.

use rusqlite::{OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{Store, StoreError};

/// Colours a profile's mark can have; the interface owns the actual ones.
pub const COLORS: i64 = 8;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Profile {
    #[ts(type = "number")]
    pub id: i64,
    /// Empty for the first profile until it is renamed: shown translated.
    pub name: String,
    #[ts(type = "number")]
    pub color: i64,
    /// Commit author; `None` leaves Git's own configuration in charge.
    pub user_name: Option<String>,
    pub user_email: Option<String>,
    /// Path of the private SSH key; `None` uses the system's SSH settings.
    pub ssh_key: Option<String>,
}

/// What the user can change of a profile.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ProfileFields {
    pub name: String,
    #[ts(type = "number")]
    pub color: i64,
    pub user_name: Option<String>,
    pub user_email: Option<String>,
    pub ssh_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ProfileList {
    pub profiles: Vec<Profile>,
    #[ts(type = "number")]
    pub active: i64,
}

const COLUMNS: &str = "id, name, color, user_name, user_email, ssh_key";

fn profile(row: &Row<'_>) -> rusqlite::Result<Profile> {
    Ok(Profile {
        id: row.get(0)?,
        name: row.get(1)?,
        color: row.get(2)?,
        user_name: row.get(3)?,
        user_email: row.get(4)?,
        ssh_key: row.get(5)?,
    })
}

fn optional(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|v| !v.is_empty())
}

impl Store {
    /// All profiles in the order they were made, and the one in use.
    pub fn list_profiles(&self) -> Result<ProfileList, StoreError> {
        let mut stmt = self.conn.prepare(&format!("SELECT {COLUMNS} FROM profiles ORDER BY id"))?;
        let profiles = stmt.query_map([], profile)?.collect::<Result<_, _>>()?;
        Ok(ProfileList { profiles, active: self.active_profile()?.id })
    }

    pub fn active_profile(&self) -> Result<Profile, StoreError> {
        let sql = format!("SELECT {COLUMNS} FROM profiles ORDER BY is_active DESC, id LIMIT 1");
        Ok(self.conn.query_row(&sql, [], profile)?)
    }

    pub fn profile(&self, id: i64) -> Result<Option<Profile>, StoreError> {
        let sql = format!("SELECT {COLUMNS} FROM profiles WHERE id = ?1");
        Ok(self.conn.query_row(&sql, [id], profile).optional()?)
    }

    /// The name, trimmed, if `id` (or a new profile) may take it. Only the
    /// first profile's untouched name may stay empty.
    fn profile_name<'a>(&self, id: Option<i64>, name: &'a str) -> Result<&'a str, StoreError> {
        let name = name.trim();
        let unnamed = id.map(|id| self.profile(id)).transpose()?.flatten().is_some_and(|p| p.name.is_empty());
        if (name.is_empty() && !unnamed) || name.chars().count() > 60 || name.chars().any(char::is_control) {
            return Err(StoreError::InvalidSetting("invalid profile name"));
        }
        let taken: bool = self.conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM profiles WHERE name = ?1 AND id IS NOT ?2)",
            (name, id),
            |row| row.get(0),
        )?;
        if taken { Err(StoreError::NameTaken) } else { Ok(name) }
    }

    pub fn create_profile(&self, fields: &ProfileFields) -> Result<Profile, StoreError> {
        let name = self.profile_name(None, &fields.name)?;
        let sql = format!(
            "INSERT INTO profiles (name, color, user_name, user_email, ssh_key) VALUES (?1, ?2, ?3, ?4, ?5)
             RETURNING {COLUMNS}"
        );
        Ok(self.conn.query_row(
            &sql,
            (
                name,
                fields.color.rem_euclid(COLORS),
                optional(fields.user_name.as_deref()),
                optional(fields.user_email.as_deref()),
                optional(fields.ssh_key.as_deref()),
            ),
            profile,
        )?)
    }

    pub fn update_profile(&self, id: i64, fields: &ProfileFields) -> Result<Profile, StoreError> {
        let name = self.profile_name(Some(id), &fields.name)?;
        let sql = format!(
            "UPDATE profiles SET name = ?2, color = ?3, user_name = ?4, user_email = ?5, ssh_key = ?6
             WHERE id = ?1 RETURNING {COLUMNS}"
        );
        let updated = self.conn.query_row(
            &sql,
            (
                id,
                name,
                fields.color.rem_euclid(COLORS),
                optional(fields.user_name.as_deref()),
                optional(fields.user_email.as_deref()),
                optional(fields.ssh_key.as_deref()),
            ),
            profile,
        );
        updated.optional()?.ok_or(StoreError::InvalidSetting("no such profile"))
    }

    /// Makes a profile the one in use, also at the next start.
    pub fn activate_profile(&self, id: i64) -> Result<Profile, StoreError> {
        let found = self.profile(id)?.ok_or(StoreError::InvalidSetting("no such profile"))?;
        self.conn.execute("UPDATE profiles SET is_active = (id = ?1)", [id])?;
        Ok(found)
    }

    /// Deletes a profile that is not in use, with its tabs, dashboard and
    /// account links. Repositories on disk are not touched. Accounts left
    /// without a profile stay in `unused_accounts` until their tokens are gone.
    pub fn delete_profile(&self, id: i64) -> Result<(), StoreError> {
        if self.active_profile()?.id == id {
            return Err(StoreError::InvalidSetting("the profile is in use"));
        }
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM profiles WHERE id = ?1", [id])?;
        tx.execute(super::repositories::DELETE_UNUSED, [])?;
        tx.commit()?;
        Ok(())
    }

    /// Takes a repository from one profile to another, with its tab closed in
    /// the first one.
    pub fn move_repository(&self, repository: i64, from: i64, to: i64) -> Result<(), StoreError> {
        if from == to {
            return Ok(());
        }
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "INSERT OR IGNORE INTO profile_repositories (profile_id, repository_id, is_favorite, last_opened_at)
             SELECT ?3, repository_id, is_favorite, last_opened_at FROM profile_repositories
             WHERE profile_id = ?2 AND repository_id = ?1",
            (repository, from, to),
        )?;
        tx.execute(
            "DELETE FROM profile_repositories WHERE profile_id = ?2 AND repository_id = ?1",
            (repository, from),
        )?;
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fields(name: &str) -> ProfileFields {
        ProfileFields { name: name.into(), ..ProfileFields::default() }
    }

    #[test]
    fn the_first_profile_exists_and_is_in_use() {
        let store = Store::open_in_memory().unwrap();
        let list = store.list_profiles().unwrap();
        assert_eq!((list.profiles.len(), list.active), (1, 1));
        assert_eq!(list.profiles[0].name, "");
        // It may be edited without being named; a new one needs a name.
        store.update_profile(1, &ProfileFields { color: 3, ..fields("") }).unwrap();
        assert!(store.create_profile(&fields(" ")).is_err());
        store.update_profile(1, &fields("Work")).unwrap();
        assert!(store.update_profile(1, &fields("")).is_err(), "a name is not taken away again");
        assert!(matches!(store.create_profile(&fields("Work ")), Err(StoreError::NameTaken)));
    }

    #[test]
    fn profiles_keep_their_tabs_and_dashboards_apart() {
        let store = Store::open_in_memory().unwrap();
        let home = store.create_profile(&ProfileFields { user_name: Some(" ".into()), ..fields("Home") }).unwrap();
        assert_eq!(home.user_name, None);
        let shared = store.remember_repository(1, "/shared", 1).unwrap();
        let work = store.remember_repository(1, "/work", 2).unwrap();
        assert_eq!(store.remember_repository(home.id, "/shared", 9).unwrap().id, shared.id);
        store.set_favorite(1, shared.id, true).unwrap();
        let group = store.create_group(1, "Same").unwrap();
        assert_ne!(store.create_group(home.id, "Same").unwrap().id, group.id);
        store.save_open_tabs(1, &[shared.id, work.id], Some(work.id)).unwrap();
        // A repository of another profile cannot be a tab.
        store.save_open_tabs(home.id, &[work.id, shared.id], Some(shared.id)).unwrap();

        let paths =
            |id| -> Vec<String> { store.load_open_tabs(id).unwrap().into_iter().map(|t| t.repository.path).collect() };
        assert_eq!(paths(1), ["/shared", "/work"]);
        assert_eq!(paths(home.id), ["/shared"]);
        let seen = &store.list_repositories(home.id).unwrap()[0];
        assert!(!seen.favorite);
        assert_eq!(seen.last_opened_at, Some(9));

        store.move_repository(work.id, 1, home.id).unwrap();
        assert_eq!(paths(1), ["/shared"]);
        assert_eq!(store.list_repositories(home.id).unwrap().len(), 2);

        assert!(store.delete_profile(1).is_err(), "the one in use stays");
        store.activate_profile(home.id).unwrap();
        assert_eq!(store.active_profile().unwrap().id, home.id);
        store.delete_profile(1).unwrap();
        assert_eq!(store.list_repositories(home.id).unwrap().len(), 2);
        assert!(store.activate_profile(1).is_err());
    }
}
