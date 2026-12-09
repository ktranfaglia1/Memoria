-- Recently deleted: a deleted photo is hidden everywhere but kept for 30
-- days, so anyone can restore it. After that the weekly cron removes it for
-- good: its cloud files and its row. The home PC never deletes a file; it
-- moves the original into a "Removed from Memoria" folder (see removals).
ALTER TABLE photos ADD COLUMN deleted_at INTEGER;
ALTER TABLE photos ADD COLUMN deleted_by TEXT REFERENCES users (id) ON DELETE SET NULL;

CREATE INDEX photos_deleted_idx ON photos (deleted_at);

-- Originals on the home drive whose photo was removed for good: the agent
-- moves each aside, then confirms, which deletes the row.
CREATE TABLE removals (
  photo_id TEXT PRIMARY KEY,
  drive_path TEXT NOT NULL,
  removed_at INTEGER NOT NULL
);

UPDATE app_meta SET value = '10' WHERE key = 'schema_version';
