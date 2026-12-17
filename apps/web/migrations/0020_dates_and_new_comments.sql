-- A wrong date can be fixed in Memoria. taken_at is then the corrected date
-- (date_fixed = 1) and file_taken_at keeps what the file itself said, to go
-- back to. The original is never changed.
ALTER TABLE photos ADD COLUMN date_fixed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE photos ADD COLUMN file_taken_at INTEGER;

-- New comments since someone last looked: newer than comments_seen_at (when
-- they last said they'd seen them all; null is when they joined) and than
-- their comment_reads row (when they last opened that photo's comments).
ALTER TABLE users ADD COLUMN comments_seen_at INTEGER;
UPDATE users SET comments_seen_at = unixepoch() * 1000;

CREATE TABLE comment_reads (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, photo_id)
);
CREATE INDEX comment_reads_photo_idx ON comment_reads (photo_id);
CREATE INDEX comments_created_idx ON comments (created_at);

UPDATE app_meta SET value = '20' WHERE key = 'schema_version';
