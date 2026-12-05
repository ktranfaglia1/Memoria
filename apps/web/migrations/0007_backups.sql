-- Backups of the library drive to the WD drive (restic), reported by the
-- agent. A photo's cloud original is deleted only after a backup that is
-- confirmed to contain it (backed_up_at set).
ALTER TABLE photos ADD COLUMN backed_up_at INTEGER;

CREATE TABLE backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id TEXT NOT NULL REFERENCES agent_tokens (id) ON DELETE CASCADE,
  -- 'backup' or 'verify' (a test restore)
  kind TEXT NOT NULL,
  snapshot_id TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  photo_count INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  received_at INTEGER NOT NULL
);

CREATE INDEX backups_finished_at ON backups (finished_at);

UPDATE app_meta SET value = '7' WHERE key = 'schema_version';
