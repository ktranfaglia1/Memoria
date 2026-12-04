-- Albums in the shared library. Removing a photo from an album never
-- deletes the photo; deleting an album removes only its memberships.
CREATE TABLE albums (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cover_photo_id TEXT REFERENCES photos (id) ON DELETE SET NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE album_photos (
  album_id TEXT NOT NULL REFERENCES albums (id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
  added_by TEXT NOT NULL REFERENCES users (id),
  added_at INTEGER NOT NULL,
  PRIMARY KEY (album_id, photo_id)
);

CREATE INDEX album_photos_photo_idx ON album_photos (photo_id);

UPDATE app_meta SET value = '6' WHERE key = 'schema_version';
