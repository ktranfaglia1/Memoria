-- Thumbnails and previews (R2 thumbs/<id>.jpg and previews/<id>.jpg) and the
-- photo's displayed size, for the gallery.
ALTER TABLE photos ADD COLUMN has_thumb INTEGER NOT NULL DEFAULT 0;
ALTER TABLE photos ADD COLUMN has_preview INTEGER NOT NULL DEFAULT 0;
ALTER TABLE photos ADD COLUMN width INTEGER;
ALTER TABLE photos ADD COLUMN height INTEGER;

-- The gallery lists photos newest first by date taken (or upload date).
CREATE INDEX photos_gallery_idx
  ON photos (coalesce(taken_at, uploaded_at, created_at) DESC, id DESC);

UPDATE app_meta SET value = '5' WHERE key = 'schema_version';
