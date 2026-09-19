-- Personal Access Tokens: long-lived bearer credentials a user mints in the web
-- UI so headless clients (the docdrop CLI) can authenticate without an OAuth flow.
-- Only the sha-256 hash of the token is stored; the plaintext is shown once at creation.
CREATE TABLE IF NOT EXISTS pats (
  id            TEXT PRIMARY KEY,        -- public id, shown in the UI and used to revoke
  token_hash    TEXT NOT NULL UNIQUE,    -- sha-256 hex of the full token string
  user_id       TEXT NOT NULL,           -- writer identity this PAT acts as (Entra oid / debug user)
  label         TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER
);

CREATE INDEX IF NOT EXISTS idx_pats_user ON pats(user_id);
