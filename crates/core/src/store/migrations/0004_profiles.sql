-- Profiles (Phase 12): each has its own tabs, dashboard and accounts, and may
-- have its own commit identity and SSH key. Everything known so far goes to
-- the first profile, whose empty name is shown translated.

CREATE TABLE profiles (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  color       INTEGER NOT NULL DEFAULT 0,
  user_name   TEXT,
  user_email  TEXT,
  ssh_key     TEXT,
  is_active   INTEGER NOT NULL DEFAULT 0
);
INSERT INTO profiles (id, name, is_active) VALUES (1, '', 1);

CREATE TABLE profile_groups (
  id          INTEGER PRIMARY KEY,
  profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  position    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (profile_id, name)
);
INSERT INTO profile_groups (id, profile_id, name, position)
  SELECT id, 1, name, position FROM repo_groups;

CREATE TABLE profile_repositories (
  profile_id      INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  repository_id   INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  is_favorite     INTEGER NOT NULL DEFAULT 0,
  group_id        INTEGER REFERENCES profile_groups(id) ON DELETE SET NULL,
  last_opened_at  INTEGER,
  PRIMARY KEY (profile_id, repository_id)
);
INSERT INTO profile_repositories (profile_id, repository_id, is_favorite, group_id, last_opened_at)
  SELECT 1, id, is_favorite, group_id, last_opened_at FROM repositories;

CREATE TABLE profile_tabs (
  profile_id     INTEGER NOT NULL,
  position       INTEGER NOT NULL,
  repository_id  INTEGER NOT NULL,
  is_active      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (profile_id, position),
  UNIQUE (profile_id, repository_id),
  FOREIGN KEY (profile_id, repository_id)
    REFERENCES profile_repositories(profile_id, repository_id) ON DELETE CASCADE
);
INSERT INTO profile_tabs (profile_id, position, repository_id, is_active)
  SELECT 1, position, repository_id, is_active FROM open_tabs;

CREATE TABLE profile_accounts (
  profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  account_id  INTEGER NOT NULL REFERENCES provider_accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, account_id)
);
INSERT INTO profile_accounts (profile_id, account_id) SELECT 1, id FROM provider_accounts;

DROP TABLE open_tabs;
ALTER TABLE repositories DROP COLUMN group_id;
ALTER TABLE repositories DROP COLUMN is_favorite;
ALTER TABLE repositories DROP COLUMN last_opened_at;
DROP TABLE repo_groups;
