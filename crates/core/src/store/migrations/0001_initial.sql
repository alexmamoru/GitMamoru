-- Application metadata only. Nothing derived from Git is stored here (STACK-5).

CREATE TABLE repo_groups (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  position  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE repositories (
  id              INTEGER PRIMARY KEY,
  path            TEXT NOT NULL UNIQUE,
  display_name    TEXT,
  is_favorite     INTEGER NOT NULL DEFAULT 0,
  group_id        INTEGER REFERENCES repo_groups(id) ON DELETE SET NULL,
  added_at        INTEGER NOT NULL,
  last_opened_at  INTEGER
);

CREATE TABLE open_tabs (
  position        INTEGER PRIMARY KEY,
  repository_id   INTEGER NOT NULL UNIQUE REFERENCES repositories(id) ON DELETE CASCADE,
  is_active       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

CREATE TABLE repo_settings (
  repository_id   INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  key             TEXT NOT NULL,
  value           TEXT NOT NULL,
  PRIMARY KEY (repository_id, key)
);
