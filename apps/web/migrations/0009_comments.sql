-- Short notes on photos, visible to everyone in the family. Deleting a photo
-- deletes its comments; a person's comments go if their account is removed.
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  photo_id TEXT NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX comments_photo_idx ON comments (photo_id, created_at);

UPDATE app_meta SET value = '9' WHERE key = 'schema_version';
