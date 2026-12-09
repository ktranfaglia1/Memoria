-- Videos: their length, and the R2 multipart upload in progress for files
-- too large to send in one request.
ALTER TABLE photos ADD COLUMN duration_ms INTEGER;
ALTER TABLE photos ADD COLUMN multipart_id TEXT;

UPDATE app_meta SET value = '11' WHERE key = 'schema_version';
