-- One-off: renames the demo's made-up family from Maya, Daniel, Nana and Leo
-- to the Muses (src/lib/server/demo-family.ts), keeping their photos,
-- albums, hearts and comments. Safe to run twice. From apps/web:
--   pnpm exec wrangler d1 execute memoria-demo --remote --file scripts/demo-rename.sql
UPDATE users SET name = 'Clio', email = 'clio@example.com' WHERE email = 'maya@example.com';
UPDATE users SET name = 'Apollo', email = 'apollo@example.com' WHERE email = 'daniel@example.com';
UPDATE users SET name = 'Mnemosyne', email = 'mnemosyne@example.com' WHERE email = 'nana@example.com';
UPDATE users SET name = 'Thalia', email = 'thalia@example.com' WHERE email = 'leo@example.com';
UPDATE albums SET name = 'Mnemosyne''s picks' WHERE name = 'Nana''s picks';
