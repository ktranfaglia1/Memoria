-- Light or dark, chosen in the account menu. NULL: the default, dark.
ALTER TABLE users ADD COLUMN theme TEXT CHECK (theme IN ('light', 'dark'));
UPDATE app_meta SET value = '16' WHERE key = 'schema_version';
