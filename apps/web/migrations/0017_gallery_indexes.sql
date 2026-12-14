-- The gallery reads a page at a time, newest first. Since photos_deleted_idx
-- (0010), SQLite chose it for "deleted_at IS NULL" over photos_gallery_idx,
-- so every page read and sorted the whole library. This one serves the
-- photos people browse in gallery order, and replaces both. The expression
-- must stay the same as sortDate in src/lib/server/gallery.ts, or SQLite
-- won't use it.
CREATE INDEX photos_sort_idx ON photos (
  deleted_at,
  coalesce(taken_at, uploaded_at, created_at),
  id
);
DROP INDEX photos_deleted_idx;
DROP INDEX photos_gallery_idx;

-- "On this day" looks up a few days around today in each earlier year.
CREATE INDEX photos_taken_idx ON photos (taken_at);

-- The "Added by" filter, and the list of people who have added photos.
CREATE INDEX photos_uploaded_by_idx ON photos (uploaded_by);

UPDATE app_meta SET value = '17' WHERE key = 'schema_version';
