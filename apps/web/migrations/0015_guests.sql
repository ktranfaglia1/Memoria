-- Demo visitors sign in as anonymous guests (Better Auth's anonymous plugin,
-- enabled only in the demo deployment). Always 0 on the family site.
ALTER TABLE users ADD COLUMN is_anonymous INTEGER NOT NULL DEFAULT 0;

UPDATE app_meta SET value = '15' WHERE key = 'schema_version';
