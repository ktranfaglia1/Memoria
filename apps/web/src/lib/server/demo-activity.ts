import { newPhotoId } from "@memoria/shared";
import { DEMO_FAMILY } from "./demo-family.ts";

/** The grandmother, whose picks make an album. */
const MNEMOSYNE = DEMO_FAMILY[2];

/**
 * Makes the demo look lived in: a few albums, hearts and comments from its
 * made-up family, worked out from when the sample photos were taken. Nothing
 * here looks at the pictures, so the comments have to suit any photo.
 */

const HOUR = 60 * 60 * 1000;

/** Fewer photos than this don't make an album. */
const ALBUM_MIN = 3;
const SEASON_ALBUMS = 4;
const PICKS = 8;

/** Who says what, under one photo: indexes into the family. */
const THREADS: { by: number; says: string }[][] = [
  [
    { by: 2, says: "Oh, I love this one. Who took it?" },
    { by: 1, says: "Me! It only took about twenty tries." },
    { by: 2, says: "Worth every one ❤️" },
  ],
  [{ by: 0, says: "Frame this one!" }],
  [
    { by: 3, says: "New wallpaper, thank you." },
    { by: 0, says: "Already beat you to it 😄" },
  ],
  [{ by: 2, says: "This made my day." }],
  [{ by: 1, says: "How is this already so long ago?" }],
  [{ by: 2, says: "Could someone print this for my fridge?" }],
  [{ by: 3, says: "A classic." }],
];

export interface SamplePhoto {
  id: string;
  /** When it was taken (ms). */
  date: number;
}

export interface SampleActivity {
  /** Who added which photos, and when: a month's photos in one sitting. */
  uploads: { by: string; at: number; ids: string[] }[];
  albums: { id: string; name: string; by: string; at: number; ids: string[] }[];
  hearts: { photoId: string; by: string; at: number }[];
  comments: {
    id: string;
    photoId: string;
    by: string;
    body: string;
    at: number;
  }[];
}

/** "Spring 2026"; a winter has both its years, "Winter 2026–27". */
export function seasonOf(date: number): string {
  const day = new Date(date);
  const month = day.getUTCMonth();
  const season = ["Winter", "Spring", "Summer", "Fall"][
    Math.floor(((month + 1) % 12) / 3)
  ]!;
  if (season !== "Winter") return `${season} ${day.getUTCFullYear()}`;
  const from = day.getUTCFullYear() - (month === 11 ? 0 : 1);
  return `Winter ${from}–${String((from + 1) % 100).padStart(2, "0")}`;
}

/** `n` of the list, spread evenly from its first to its last. */
function spread<T>(list: T[], n: number): T[] {
  if (list.length <= n) return list;
  if (n === 1) return [list[0]!];
  return Array.from(
    { length: n },
    (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]!,
  );
}

/** `family` is the made-up family's user ids (DEMO_FAMILY's order). */
export function sampleActivity(
  photos: SamplePhoto[],
  family: string[],
  now: number,
): SampleActivity {
  const who = (n: number) => family[n % family.length]!;
  const before = (at: number) => Math.min(now, at);
  const list = [...photos].sort(
    (a, b) => b.date - a.date || (a.id < b.id ? 1 : -1),
  );

  // Each month's photos were added together, just after its last one.
  const uploads: SampleActivity["uploads"] = [];
  let month = "";
  for (const photo of list) {
    const its = new Date(photo.date).toISOString().slice(0, 7);
    if (its !== month) {
      month = its;
      uploads.push({
        by: who(uploads.length),
        at: before(photo.date + HOUR),
        ids: [],
      });
    }
    uploads.at(-1)!.ids.push(photo.id);
  }

  const seasons = new Map<string, SamplePhoto[]>();
  for (const photo of list) {
    const name = seasonOf(photo.date);
    seasons.set(name, [...(seasons.get(name) ?? []), photo]);
  }
  const albums = [...seasons]
    .filter(([, inSeason]) => inSeason.length >= ALBUM_MIN)
    .slice(0, SEASON_ALBUMS)
    .map(([name, inSeason], i) => ({
      id: newPhotoId(),
      name,
      by: who(i),
      at: before(inSeason[0]!.date + HOUR),
      ids: inSeason.map((photo) => photo.id),
    }));
  if (list.length > PICKS) {
    albums.push({
      id: newPhotoId(),
      name: `${MNEMOSYNE}'s picks`,
      by: who(2),
      at: before(list[0]!.date + 2 * HOUR),
      ids: spread(list, PICKS).map((photo) => photo.id),
    });
  }

  // About one photo in four; the talked-about ones among them.
  const loved = spread(list, Math.ceil(list.length / 4));
  return {
    uploads,
    albums,
    hearts: loved.map((photo, i) => ({
      photoId: photo.id,
      by: who(i),
      at: before(photo.date + (i + 1) * HOUR),
    })),
    comments: loved.slice(0, THREADS.length).flatMap((photo, i) =>
      THREADS[i]!.map((comment, n) => ({
        id: newPhotoId(),
        photoId: photo.id,
        by: who(comment.by),
        body: comment.says,
        // In order, and never in the future.
        at: Math.min(
          photo.date + (n + 2) * HOUR,
          now - (THREADS[i]!.length - n) * 60_000,
        ),
      })),
    ),
  };
}
