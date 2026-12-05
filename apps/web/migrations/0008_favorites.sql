-- Each person's own favorites. Hearting a photo never changes it for anyone
-- else; deleting a photo or a person removes their hearts.
CREATE TABLE favorites (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, photo_id)
);

CREATE INDEX favorites_photo_idx ON favorites (photo_id);

UPDATE app_meta SET value = '8' WHERE key = 'schema_version';
