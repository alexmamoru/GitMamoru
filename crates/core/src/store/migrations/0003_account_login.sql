-- The name an account's API signs in with where the token alone is not
-- enough (Bitbucket Cloud: the Atlassian account's e-mail) (Phase 11).
ALTER TABLE provider_accounts ADD COLUMN login TEXT;
