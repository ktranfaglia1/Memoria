/**
 * Draws Memoria's icon, "Ne obliviscaris" (do not forget): a forget-me-not
 * with a camera aperture at its heart. Writes every icon in public/:
 *
 *   node scripts/icons.ts
 *
 * - favicon.svg, icon-small-*.png: the rounded tile, flat so it stays crisp
 *   at small sizes: browser tabs, and the corner of the installed app's
 *   window on a computer (a manifest lists an icon for each size).
 * - icon.svg, icon-192.png, icon-512.png, apple-touch-icon.png: the installed
 *   app's icon, full-bleed squares; iOS and Android round the corners
 *   themselves. Lit from above with raised petals, to sit among iOS's glass
 *   icons: a web app gets one flat, opaque picture there, so the light is
 *   drawn in.
 * - icon-maskable-512.png: the flower kept inside the circle Android may crop
 *   to (the middle 80%).
 * - mark.svg, mark-light.svg: the flower without its tile, beside the
 *   wordmark and on pages (terracotta, lighter in dark mode) or on photos and
 *   dark slides (cream). The gaps between petals are cut out, so the
 *   background shows through.
 *
 * - demo-preview.png: what a shared link to the demo shows.
 *
 * After a change, bump the ?v= on every icon URL (both .webmanifest files,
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

/** The installed app's icon: a glowing tile, and petals that cast shadows. */
function litIcon(scale: number): string {
  const petal = 78;
  const lit = [0, 1, 2, 3, 4]
    .map((k) => {
      const [x, y] = at(104, -90 + 72 * k);
      return `<circle cx="${x}" cy="${y}" r="${petal}" fill="url(#petal)" filter="url(#raised)"/><circle cx="${x}" cy="${y}" r="${petal - 1.5}" fill="none" stroke="url(#rim)" stroke-width="3"/>`;
    })
    .join("");
  const defs = `<defs><linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ff9a5c"/><stop offset="1" stop-color="#d9481c"/></linearGradient><radialGradient id="glow" cx=".5" cy=".1" r=".8"><stop stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><linearGradient id="petal" gradientUnits="userSpaceOnUse" x1="256" y1="70" x2="256" y2="440"><stop stop-color="#fff"/><stop offset="1" stop-color="#ffe9d6"/></linearGradient><linearGradient id="rim" x1="0" y1="0" x2=".4" y2="1"><stop stop-color="#fff" stop-opacity=".95"/><stop offset=".5" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#fff" stop-opacity=".35"/></linearGradient><linearGradient id="heart" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#e8622c"/><stop offset="1" stop-color="#c23f14"/></linearGradient><filter id="raised" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="7" stdDeviation="9" flood-color="#8a2a08" flood-opacity=".38"/></filter></defs>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}<rect width="512" height="512" fill="url(#tile)"/><rect width="512" height="512" fill="url(#glow)"/><g transform="${place(scale)}">${lit}<circle cx="256" cy="256" r="58" fill="url(#heart)" filter="url(#raised)"/>${aperture("none", "#fffaf3", "#ffd45e")}</g></svg>\n`;
}

/** The picture beside a shared link to the demo: the flower and three prints. */
function demoPreview(): string {
  const print = (x: number, y: number, turn: number, scene: string) =>
    `<g transform="translate(${x} ${y}) rotate(${turn})"><rect x="-130" y="-155" width="260" height="310" rx="10" fill="#fffdf9" filter="url(#soft)"/><svg x="-106" y="-131" width="212" height="212" viewBox="0 0 48 48" preserveAspectRatio="none"><rect width="48" height="48" fill="#f6e3cf"/>${scene}</svg></g>`;
  const sun = `<circle cx="34" cy="14" r="6" fill="${GOLD}"/><path d="M0 48V34l12-10 10 9 9-7 17 14v8Z" fill="#8fae86"/>`;
  const sea = `<circle cx="14" cy="13" r="5" fill="${GOLD}"/><path d="M0 30c4-3 8-3 12 0s8 3 12 0 8-3 12 0 8 3 12 0v18H0Z" fill="#8db4c0"/><path d="M0 38c4-3 8-3 12 0s8 3 12 0 8-3 12 0 8 3 12 0v10H0Z" fill="#6b98a8"/>`;
  const tree = `<path d="M0 48V40h48v8Z" fill="#a9c29d"/><path d="M22.5 41v-11h3v11Z" fill="#8a6f57"/><circle cx="24" cy="21" r="10.5" fill="#7fa275"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630"><defs><filter id="soft" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#2b1a10" flood-opacity=".35"/></filter></defs><rect width="1200" height="630" fill="${TERRACOTTA}"/><g transform="translate(60 91) scale(.875)">${flower(1.25)}</g>${print(680, 345, -9, sun)}${print(1005, 350, 8, tree)}${print(843, 300, 1, sea)}</svg>`;
}

const tile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${TERRACOTTA}"/>${flower(1.1)}</svg>\n`;
// The lit petals reach 182 of the 256 half-width at scale 1: 1.14 leaves about
// 9% padding; 1.06 keeps the maskable icon inside its 205 safe radius.
const square = litIcon(1.14);
const maskable = litIcon(1.06);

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
  ...[16, 24, 32, 48].map((size) => png(tile, size, `icon-small-${size}.png`)),
  png(square, 180, "apple-touch-icon.png"),
  png(square, 192, "icon-192.png"),
  png(square, 512, "icon-512.png"),
  png(maskable, 512, "icon-maskable-512.png"),
]);
await sharp(Buffer.from(demoPreview()))
  .resize(1200, 630)
  .png({ palette: true, compressionLevel: 9 })
  .toFile(resolve(PUBLIC, "demo-preview.png"));
console.log("Icons written to public/.");
