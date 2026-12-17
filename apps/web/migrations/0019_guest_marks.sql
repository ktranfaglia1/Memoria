-- What a demo guest did to a sample photo, for that guest alone: 'deleted'
-- hides it from them, 'unhearted' takes the sample family's heart off it. The
-- photo itself never changes, so guests don't affect each other, and the
-- nightly reset clears these along with the guests. Always empty on the
-- family site.
CREATE TABLE guest_marks (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('deleted', 'unhearted')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, photo_id, kind)
);

CREATE INDEX guest_marks_photo_idx ON guest_marks (photo_id);

UPDATE app_meta SET value = '19' WHERE key = 'schema_version';
