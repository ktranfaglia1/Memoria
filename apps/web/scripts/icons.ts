/**
 * Draws Memoria's icon, "Ne obliviscaris" (do not forget): a forget-me-not
 * with a camera aperture at its heart. Writes every icon in public/:
 *
 *   node scripts/icons.ts
 *
 * - favicon.svg: the rounded tile (browser tabs, the header, sign-in).
 * - icon.svg, icon-192.png, icon-512.png, apple-touch-icon.png: full-bleed
 *   squares; iOS and Android round the corners themselves.
 * - icon-maskable-512.png: the flower kept inside the circle Android may crop
 *   to (the middle 80%).
 *
 * After a change, bump the ?v= on every icon URL (manifest.webmanifest,
 * BaseLayout, AppHeader, sign-in, InstallHint) so browsers and installed apps fetch the
 * new files.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";

const PUBLIC = resolve(import.meta.dirname, "../public");
const TERRACOTTA = "#b4532a";
const CREAM = "#faf8f5";
const GOLD = "#ecc15a";

const n = (v: number) => Number(v.toFixed(2));
const at = (r: number, deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [n(256 + r * Math.cos(a)), n(256 + r * Math.sin(a))];
};

/** The flower, centred in a 512 square, `scale` times its drawn size. */
function flower(scale: number): string {
  const petals = [0, 1, 2, 3, 4]
    .map((k) => {
      const [x, y] = at(104, -90 + 72 * k);
      return `<circle cx="${x}" cy="${y}" r="76" fill="${CREAM}" stroke="${TERRACOTTA}" stroke-width="12"/>`;
    })
    .join("");

  // The aperture: a gold pentagon whose edges run on to the rim, like iris blades.
  const rim = 46;
  const corners = [0, 1, 2, 3, 4].map((k) => at(19, -90 + 72 * k));
  const blades = corners
    .map((from, k) => {
      const to = corners[(k + 1) % 5]!;
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      const length = Math.hypot(dx, dy);
      const [ux, uy] = [dx / length, dy / length];
      const [px, py] = [to[0] - 256, to[1] - 256];
      const b = px * ux + py * uy;
      const t = -b + Math.sqrt(b * b - (px * px + py * py - rim * rim));
      return `<line x1="${from[0]}" y1="${from[1]}" x2="${n(to[0] + ux * t)}" y2="${n(to[1] + uy * t)}"/>`;
    })
    .join("");

  return `<g transform="translate(256 256) scale(${scale}) rotate(-8) translate(-256 -256)">${petals}<circle cx="256" cy="256" r="${rim + 8}" fill="${TERRACOTTA}"/><circle cx="256" cy="256" r="${rim}" fill="none" stroke="${CREAM}" stroke-width="7"/><polygon points="${corners.map((c) => c.join(",")).join(" ")}" fill="${GOLD}"/><g stroke="${CREAM}" stroke-width="6" stroke-linecap="round">${blades}</g></g>`;
}

const svg = (background: string, scale: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${background}${flower(scale)}</svg>\n`;

// The petals reach 186 of the 256 half-width at scale 1: 1.1 leaves about 9%
// padding; 1.06 keeps the maskable icon inside its 205 safe radius.
const tile = svg(
  `<rect width="512" height="512" rx="112" fill="${TERRACOTTA}"/>`,
  1.1,
);
const square = svg(
  `<rect width="512" height="512" fill="${TERRACOTTA}"/>`,
  1.1,
);
const maskable = svg(
  `<rect width="512" height="512" fill="${TERRACOTTA}"/>`,
  1.06,
);

writeFileSync(resolve(PUBLIC, "favicon.svg"), tile);
writeFileSync(resolve(PUBLIC, "icon.svg"), square);
const png = (source: string, size: number, name: string) =>
  sharp(Buffer.from(source), { density: (72 * size) / 512 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(resolve(PUBLIC, name));
await Promise.all([
  png(square, 180, "apple-touch-icon.png"),
  png(square, 192, "icon-192.png"),
  png(square, 512, "icon-512.png"),
  png(maskable, 512, "icon-maskable-512.png"),
]);
console.log("Icons written to public/.");
