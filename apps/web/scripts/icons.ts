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
 * - mark.svg, mark-light.svg: the flower without its tile, beside the
 *   wordmark and on pages (terracotta, lighter in dark mode) or on photos and
 *   dark slides (cream). The gaps between petals are cut out, so the
 *   background shows through.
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
/** The app's accent in dark mode, for the mark on dark pages. */
const TERRACOTTA_ON_DARK = "#e39a72";

const n = (v: number) => Number(v.toFixed(2));
const at = (r: number, deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [n(256 + r * Math.cos(a)), n(256 + r * Math.sin(a))];
};

/** The flower, centred in a 512 square, `scale` times its drawn size. */
function flower(scale: number): string {
  return `<g transform="${place(scale)}">${petals(CREAM, TERRACOTTA)}${aperture(TERRACOTTA, CREAM)}</g>`;
}

const place = (scale: number) =>
  `translate(256 256) scale(${scale}) rotate(-8) translate(-256 -256)`;

/** Five petals, each outlined in `edge` so it stands apart from the last. */
function petals(fill: string, edge: string): string {
  return [0, 1, 2, 3, 4]
    .map((k) => {
      const [x, y] = at(104, -90 + 72 * k);
      return `<circle cx="${x}" cy="${y}" r="76" fill="${fill}" stroke="${edge}" stroke-width="12"/>`;
    })
    .join("");
}

/** The aperture at the heart: a gold pentagon whose edges run on to a rim. */
function aperture(gap: string, lines: string, eye = GOLD): string {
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

  return `<circle cx="256" cy="256" r="${rim + 8}" fill="${gap}"/><circle cx="256" cy="256" r="${rim}" fill="none" stroke="${lines}" stroke-width="7"/><polygon points="${corners.map((c) => c.join(",")).join(" ")}" fill="${eye}"/><g stroke="${lines}" stroke-width="6" stroke-linecap="round">${blades}</g>`;
}

/**
 * The flower alone, in `color`, with the gaps between petals cut out: drawn
 * as a mask (white shows, black cuts), then filled. No tile, so it fills more
 * of the square.
 */
function mark(color: string, id: string, onDark?: string): string {
  const scale = 1.3;
  // An SVG used as an image still follows the device's light or dark mode.
  const style = onDark
    ? `<style>.f{fill:${color}}@media (prefers-color-scheme:dark){.f{fill:${onDark}}}</style>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${style}<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><g transform="${place(scale)}">${petals("#fff", "#000")}${aperture("#000", "#fff", "#000")}</g></mask><rect class="f" width="512" height="512" fill="${color}" mask="url(#${id})"/><g transform="${place(scale)}">${aperture("none", "none")}</g></svg>\n`;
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
writeFileSync(
  resolve(PUBLIC, "mark.svg"),
  mark(TERRACOTTA, "petals", TERRACOTTA_ON_DARK),
);
writeFileSync(resolve(PUBLIC, "mark-light.svg"), mark(CREAM, "petals-light"));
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
