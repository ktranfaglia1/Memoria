-- Upload's "Recently added", newest first by when each photo arrived. The
-- expression must stay the same as addedAt in src/lib/server/gallery.ts.
CREATE INDEX photos_added_idx ON photos (
  deleted_at,
  coalesce(uploaded_at, created_at),
  id
);

-- How full the cloud inbox is, checked before every upload batch.
CREATE INDEX photos_in_cloud_idx ON photos (original_in_cloud);

UPDATE app_meta SET value = '18' WHERE key = 'schema_version';
