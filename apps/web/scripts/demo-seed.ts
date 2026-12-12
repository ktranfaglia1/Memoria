/**
 * Fills the public demo with sample photos.
 *
 *   node scripts/demo-seed.ts <folder> [--local | --remote]
 *
 * Every image in <folder> becomes a photo; each subfolder also becomes an
 * album of its images. Each image is re-encoded, which drops all of its
 * metadata (location, camera, names) apart from the date it was taken, and
 * named photo-001.jpg and so on. (Admins can also add photos one by one from
 * the admin page: Admin → Demo.) The photos are shared among a made-up family
 * that also leaves a few comments and favorites.
 *
 * Without --local or --remote it only prepares .demo-seed/ (images and
 * seed.sql) to look over. --local fills the local demo (`CLOUDFLARE_ENV=demo
 * pnpm dev`); --remote fills the deployed one. Either way it replaces
 * everything in the demo, photos added from the admin page included, and it only ever touches the memoria-demo database
 * and bucket: never the family library.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import exifr from "exifr";
import sharp from "sharp";
import { DEMO_FAMILY, demoFamilyEmail } from "../src/lib/server/demo-family.ts";

const DATABASE = "memoria-demo";
const BUCKET = "memoria-demo";
const OUT = resolve(import.meta.dirname, "../.demo-seed");
const CONFIG = resolve(import.meta.dirname, "../wrangler.jsonc");
const IMAGE = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".avif",
  ".tif",
  ".tiff",
]);

const COMMENTS = [
  "Look at those smiles!",
  "I love this one.",
  "Best day of the summer.",
  "Frame this one!",
  "Where was this?",
  "This made my day ❤️",
  "Can't believe how little everyone was.",
  "Such a good trip.",
  "A classic.",
  "Need a copy of this for the fridge.",
  "The light here is beautiful.",
  "We have to go back.",
];

const args = process.argv.slice(2);
const target = args.includes("--remote")
  ? "remote"
  : args.includes("--local")
    ? "local"
    : null;
const folder = args.find((a) => !a.startsWith("--"));
if (!folder) {
  console.error(
    "Usage: node scripts/demo-seed.ts <folder> [--local | --remote]",
  );
  process.exit(1);
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const newId = () =>
  Array.from({ length: 16 }, () => ID_ALPHABET[randomInt(32)]).join("");
const q = (v: string | number | null) =>
  v === null
    ? "NULL"
    : typeof v === "number"
      ? String(v)
      : `'${v.replaceAll("'", "''")}'`;
const pick = <T>(list: T[]) => list[randomInt(list.length)]!;

// The images: top-level ones, and one album per subfolder.
const root = resolve(folder);
const files: { path: string; album: string | null }[] = [];
for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) =>
  a.name.localeCompare(b.name),
)) {
  const path = join(root, entry.name);
  if (entry.isDirectory()) {
    for (const name of readdirSync(path).sort()) {
      if (IMAGE.has(extname(name).toLowerCase()))
        files.push({ path: join(path, name), album: entry.name });
      else console.warn(`skipped ${entry.name}/${name} (not a still image)`);
    }
  } else if (IMAGE.has(extname(entry.name).toLowerCase())) {
    files.push({ path, album: null });
  } else {
    console.warn(`skipped ${entry.name} (not a still image)`);
  }
}
if (files.length === 0) {
  console.error(`No images in ${root}.`);
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
for (const dir of ["thumbs", "previews", "inbox"])
  mkdirSync(join(OUT, dir), { recursive: true });

const now = Date.now();
const family = DEMO_FAMILY.map((name) => ({
  id: newId(),
  name,
  email: demoFamilyEmail(name),
}));
const sql: string[] = [
  "-- The demo's sample library, made by scripts/demo-seed.ts. Replaces everything.",
  ...[
    "comments",
    "favorites",
    "album_photos",
    "albums",
    "client_events",
    "photos",
    "sessions",
    "accounts",
    "verifications",
    "users",
  ].map((table) => `DELETE FROM ${table};`),
  ...family.map(
    (u) =>
      `INSERT INTO users (id, name, email, email_verified, created_at, updated_at) VALUES (${q(u.id)}, ${q(u.name)}, ${q(u.email)}, 1, ${now}, ${now});`,
  ),
];

const photos: { id: string; at: number; album: string | null }[] = [];
for (const [i, file] of files.entries()) {
  const input = readFileSync(file.path);
  // Only the date survives from the file's metadata.
  const exif = await exifr
    .parse(input, ["DateTimeOriginal", "CreateDate"])
    .catch(() => null);
  const taken: Date | undefined = exif?.DateTimeOriginal ?? exif?.CreateDate;
  const takenAt =
    taken instanceof Date && !Number.isNaN(taken.getTime())
      ? taken.getTime()
      : statSync(file.path).mtimeMs;

  // rotate() turns the pixels upright; sharp writes no metadata unless asked.
  const upright = () => sharp(input).rotate();
  const original = await upright()
    .resize({
      width: 3072,
      height: 3072,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 88 })
    .toBuffer();
  const preview = await upright()
    .resize({
      width: 2048,
      height: 2048,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
  const thumb = await upright()
    .resize({
      width: 400,
      height: 400,
      fit: "outside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 75 })
    .toBuffer();

  const id = newId();
  writeFileSync(join(OUT, "inbox", id), original);
  writeFileSync(join(OUT, "previews", `${id}.jpg`), preview.data);
  writeFileSync(join(OUT, "thumbs", `${id}.jpg`), thumb);

  // Added a day or two after it was taken, by one of the family.
  const uploadedAt = Math.min(
    now,
    Math.round(takenAt) + randomInt(2 * 86_400_000),
  );
  const name = `photo-${String(i + 1).padStart(3, "0")}.jpg`;
  sql.push(
    `INSERT INTO photos (id, sha256, size, content_type, original_name, uploaded_by, status, original_in_cloud, taken_at, created_at, uploaded_at, has_thumb, has_preview, width, height, backed_up_at) VALUES (${[
      q(id),
      q(createHash("sha256").update(original).digest("hex")),
      original.length,
      q("image/jpeg"),
      q(name),
      q(family[i % family.length]!.id),
      q("on_drive"),
      1,
      Math.round(takenAt),
      uploadedAt,
      uploadedAt,
      1,
      1,
      preview.info.width,
      preview.info.height,
      uploadedAt,
    ].join(", ")});`,
  );
  photos.push({ id, at: uploadedAt, album: file.album });
  console.log(
    `${name}  ${basename(file.path)}${file.album ? `  (album: ${file.album})` : ""}`,
  );
}

// Albums, from the subfolders.
for (const name of new Set(
  photos.map((p) => p.album).filter((a) => a !== null),
)) {
  const id = newId();
  const owner = pick(family).id;
  const members = photos.filter((p) => p.album === name);
  const updated = Math.max(...members.map((p) => p.at));
  sql.push(
    `INSERT INTO albums (id, name, created_by, created_at, updated_at) VALUES (${q(id)}, ${q(name)}, ${q(owner)}, ${updated}, ${updated});`,
    ...members.map(
      (p) =>
        `INSERT INTO album_photos (album_id, photo_id, added_by, added_at) VALUES (${q(id)}, ${q(p.id)}, ${q(owner)}, ${updated});`,
    ),
  );
}

// A few comments and favorites from the family.
const commented = [...photos]
  .sort(() => Math.random() - 0.5)
  .slice(0, Math.min(photos.length, COMMENTS.length));
for (const [i, photo] of commented.entries()) {
  sql.push(
    `INSERT INTO comments (id, photo_id, user_id, body, created_at) VALUES (${q(newId())}, ${q(photo.id)}, ${q(pick(family).id)}, ${q(COMMENTS[i]!)}, ${Math.min(now, photo.at + randomInt(86_400_000))});`,
  );
}
for (const member of family) {
  for (const photo of photos) {
    if (Math.random() < 0.15) {
      sql.push(
        `INSERT INTO favorites (user_id, photo_id, created_at) VALUES (${q(member.id)}, ${q(photo.id)}, ${Math.min(now, photo.at + randomInt(86_400_000))});`,
      );
    }
  }
}
writeFileSync(join(OUT, "seed.sql"), sql.join("\n") + "\n");
console.log(`\n${photos.length} photos prepared in ${OUT}`);

if (!target) {
  console.log("Nothing sent. Add --local or --remote to fill the demo.");
  process.exit(0);
}

/** Runs wrangler against the demo environment only. */
function wrangler(...rest: string[]) {
  const result = spawnSync(
    "pnpm",
    // --config: not the build's redirected config, which may be the family
    // site's.
    [
      "exec",
      "wrangler",
      ...rest,
      "--config",
      CONFIG,
      "--env",
      "demo",
      `--${target}`,
    ],
    { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" },
  );
  if (result.status !== 0) {
    console.error(result.stdout, result.stderr);
    throw new Error(`wrangler ${rest.slice(0, 3).join(" ")} failed`);
  }
}

console.log(`Filling the ${target} demo…`);
wrangler("d1", "migrations", "apply", DATABASE);
const objects = photos.flatMap((p) => [
  `thumbs/${p.id}.jpg`,
  `previews/${p.id}.jpg`,
  `inbox/${p.id}`,
]);
for (const [i, key] of objects.entries()) {
  wrangler(
    "r2",
    "object",
    "put",
    `${BUCKET}/${key}`,
    "--file",
    join(OUT, key),
    "--content-type",
    "image/jpeg",
  );
  if ((i + 1) % 30 === 0) console.log(`  ${i + 1}/${objects.length} files`);
}
// The rows last, once every file they point at is there.
wrangler("d1", "execute", DATABASE, "--file", join(OUT, "seed.sql"), "--yes");
console.log(
  "Done. Old sample files stay in the bucket; nothing points at them.",
);
