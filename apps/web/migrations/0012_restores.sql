-- Originals brought back from the home PC on request: when they arrived, so
-- the daily cron can remove them from the cloud a day later.
ALTER TABLE photos ADD COLUMN restored_at INTEGER;
CREATE INDEX photos_restored_idx ON photos (restored_at) WHERE restored_at IS NOT NULL;

UPDATE app_meta SET value = '12' WHERE key = 'schema_version';
