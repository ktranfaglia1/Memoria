-- Photos imported from an export folder on the home PC (Admin → Import). Their
-- originals never go to the cloud: while status is 'importing', the agent
-- copies <importDir>/<import_path> into the library, then they are on_drive.
ALTER TABLE photos ADD COLUMN import_path TEXT;
CREATE INDEX photos_importing_idx ON photos (created_at) WHERE status = 'importing';

UPDATE app_meta SET value = '13' WHERE key = 'schema_version';
