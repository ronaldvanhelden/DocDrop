CREATE TABLE IF NOT EXISTS notes (
  id          TEXT PRIMARY KEY,
  path        TEXT NOT NULL DEFAULT '',
  title       TEXT NOT NULL,
  content     TEXT NOT NULL DEFAULT '',
  updated_at  INTEGER NOT NULL,
  updated_by  TEXT NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  rev         INTEGER NOT NULL DEFAULT 1,
  server_seq  INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_notes_seq   ON notes(server_seq);
CREATE INDEX IF NOT EXISTS idx_notes_title ON notes(title COLLATE NOCASE) WHERE deleted = 0;

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO meta(key, value) VALUES ('seq', '0');

-- External-content FTS index over live notes; tags are extracted in the push
-- handler and written explicitly (see notesStore), so no content= sync triggers.
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
  id UNINDEXED,
  title,
  content,
  tags,
  tokenize = 'porter unicode61'
);
