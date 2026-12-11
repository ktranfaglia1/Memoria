-- How far a photo is turned clockwise in Memoria (0, 90, 180 or 270). Its
-- thumbnail and preview are stored already turned; the original is never
-- changed. Also used in image URLs (?v=) so cached copies refresh.
ALTER TABLE photos ADD COLUMN rotation INTEGER NOT NULL DEFAULT 0;

UPDATE app_meta SET value = '14' WHERE key = 'schema_version';
