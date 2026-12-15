-- Provider accounts (Phase 7). The token is never stored here: `secret_ref`
-- names the item in the Secret Service (GL-SEC-1..3).

CREATE TABLE provider_accounts (
  id            INTEGER PRIMARY KEY,
  provider      TEXT NOT NULL,               -- 'gitlab'
  instance_url  TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  username      TEXT NOT NULL,
  display_name  TEXT,
  avatar_url    TEXT,
  secret_ref    TEXT NOT NULL UNIQUE,
  -- 'keyring' or 'session' (no Secret Service: the token lives in memory only).
  storage       TEXT NOT NULL DEFAULT 'keyring',
  created_at    INTEGER NOT NULL,
  UNIQUE (provider, instance_url, user_id)
);

CREATE TABLE repo_provider_links (
  repository_id  INTEGER PRIMARY KEY REFERENCES repositories(id) ON DELETE CASCADE,
  account_id     INTEGER NOT NULL REFERENCES provider_accounts(id) ON DELETE CASCADE,
  remote_name    TEXT NOT NULL,
  project_id     TEXT NOT NULL,
  project_path   TEXT NOT NULL
);
