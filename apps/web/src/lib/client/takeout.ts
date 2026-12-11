/**
 * Making sense of a Google Takeout or iCloud export, from its file paths
 * (`webkitRelativePath`, starting with the chosen folder's name). Pure, so it
 * is unit tested on its own.
 */
import { isVideoType } from "@memoria/shared";
import { detectType } from "./upload.ts";

export interface ImportOptions {
  /** Google's "-edited" copies, when the original is there too. */
  skipEdited: boolean;
  /** The short video half of a Live Photo (a video named like a photo next to it). */
  skipLivePhotoVideos: boolean;
  /** Takeout album folders become Memoria albums. */
  makeAlbums: boolean;
}

export const DEFAULT_IMPORT_OPTIONS: ImportOptions = {
  skipEdited: true,
  skipLivePhotoVideos: true,
  makeAlbums: true,
};

export interface ExportPlan {
  /** Photos and videos to import, with their album (if any). */
  media: { path: string; album: string | null }[];
  /** Google's per-photo details, by the photo's path. */
  sidecars: Map<string, string>;
  /** iCloud "Photo Details" CSVs. */
  detailFiles: string[];
  leftOut: {
    edited: number;
    livePhotoVideos: number;
    trash: number;
    other: number;
  };
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
const stemOf = (name: string) =>
  name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : name;

/** Folders that hold everything rather than one album. */
const NOT_ALBUMS = [
  /^takeout$/i,
  /^google (photos|fotos)$/i,
  /^photos from \d{4}$/i,
  /^icloud photos( part \d+ of \d+)?$/i,
  /^photos$/i,
  /^archive$/i,
];

/** The Takeout album a file is in: its folder's name, unless that is a catch-all folder. */
export function albumOf(path: string): string | null {
  const parts = path.split("/");
  // Directly inside the chosen folder: no album.
  if (parts.length < 3) return null;
  const folder = parts[parts.length - 2]!.trim();
  if (!folder || NOT_ALBUMS.some((re) => re.test(folder))) return null;
  return folder.slice(0, 80);
}

/** Inside Google's Trash (or Bin) folder: deleted there, so left out. */
export function inTrash(path: string): boolean {
  return path
    .split("/")
    .slice(1, -1)
    .some((part) => /^(trash|bin)$/i.test(part));
}

/**
 * A media name, as Takeout's sidecar names see it: "IMG_1(1).JPG" is copy
 * (1) of "IMG_1.JPG", and an "-edited" copy shares its original's details.
 */
function lookupName(name: string): { full: string; dup: string } {
  let full = name;
  let dup = "";
  const copy = /^(.*)(\(\d+\))(\.[^.]*)$/.exec(name);
  if (copy) {
    full = copy[1]! + copy[3]!;
    dup = copy[2]!;
  }
  return { full: full.replace(/-edited(\.[^.]+)$/i, "$1"), dup };
}

/**
 * The sidecar JSON of a photo among the JSON files in its folder, or null.
 * Takeout writes "<name>.json" or "<name>.supplemental-metadata.json", cuts
 * long names short (so the sidecar may be a prefix of either), and puts the
 * "(1)" of duplicate names after the extension ("IMG_1.JPG(1).json").
 */
export function sidecarFor(name: string, jsonNames: string[]): string | null {
  const { full, dup } = lookupName(name);
  const longest = `${full}.supplemental-metadata`;
  let best: string | null = null;
  let bestLength = 0;
  for (const json of jsonNames) {
    const base = json.slice(0, -".json".length);
    const parts = /^(.*?)(\(\d+\))?$/.exec(base)!;
    const jsonBase = parts[1]!;
    if ((parts[2] ?? "") !== dup) continue;
    const matches =
      jsonBase === stemOf(full) ||
      (longest.startsWith(jsonBase) &&
        (jsonBase.length >= full.length || jsonBase.length >= 40));
    if (matches && jsonBase.length > bestLength) {
      best = json;
      bestLength = jsonBase.length;
    }
  }
  return best;
}

/** Sorts an export's files into what to import and what to leave out. */
export function planExport(
  paths: string[],
  options: ImportOptions,
): ExportPlan {
  const byDir = new Map<string, string[]>();
  for (const path of paths) {
    const dir = dirOf(path);
    const list = byDir.get(dir) ?? [];
    list.push(nameOf(path));
    byDir.set(dir, list);
  }

  const plan: ExportPlan = {
    media: [],
    sidecars: new Map(),
    detailFiles: [],
    leftOut: { edited: 0, livePhotoVideos: 0, trash: 0, other: 0 },
  };

  for (const [dir, names] of byDir) {
    const jsonNames = names.filter((n) => n.toLowerCase().endsWith(".json"));
    const typeOf = (name: string) => detectType(name, "");
    const photoStems = new Set(
      names
        .filter((n) => {
          const type = typeOf(n);
          return type !== null && !isVideoType(type);
        })
        .map((n) => stemOf(n).toLowerCase()),
    );

    for (const name of names) {
      const path = `${dir}/${name}`;
      const type = typeOf(name);
      if (!type || name.startsWith(".")) {
        if (/^photo details.*\.csv$/i.test(name)) plan.detailFiles.push(path);
        else if (!name.toLowerCase().endsWith(".json")) plan.leftOut.other++;
        continue;
      }
      if (inTrash(path)) {
        plan.leftOut.trash++;
        continue;
      }
      const edited = /^(.*)-edited(\(\d+\))?\.[^.]+$/i.exec(name);
      if (
        options.skipEdited &&
        edited &&
        photoStems.has(`${edited[1]}${edited[2] ?? ""}`.toLowerCase())
      ) {
        plan.leftOut.edited++;
        continue;
      }
      if (
        options.skipLivePhotoVideos &&
        isVideoType(type) &&
        photoStems.has(stemOf(name).toLowerCase())
      ) {
        plan.leftOut.livePhotoVideos++;
        continue;
      }
      plan.media.push({
        path,
        album: options.makeAlbums ? albumOf(path) : null,
      });
      const sidecar = sidecarFor(name, jsonNames);
      if (sidecar) plan.sidecars.set(path, `${dir}/${sidecar}`);
    }
  }
  return plan;
}

/** "Date taken" from a Takeout sidecar (photoTakenTime, in seconds), or null. */
export function takeoutTakenAt(json: string): number | null {
  try {
    const data = JSON.parse(json) as {
      photoTakenTime?: { timestamp?: string | number };
    };
    const seconds = Number(data.photoTakenTime?.timestamp);
    // Google uses 0 when it doesn't know.
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
  } catch {
    return null;
  }
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** A date from iCloud's export, e.g. "Saturday June 15,2019 3:45 PM GMT" (taken as UTC). */
export function parseAppleDate(text: string): number | null {
  const m =
    /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i.exec(
      text,
    );
  if (m) {
    const month = MONTHS.indexOf(m[1]!.toLowerCase());
    if (month >= 0) {
      const ampm = m[7]?.toUpperCase();
      const hour = ampm
        ? (Number(m[4]) % 12) + (ampm === "PM" ? 12 : 0)
        : Number(m[4]);
      return Date.UTC(
        Number(m[3]),
        month,
        Number(m[2]),
        hour,
        Number(m[5]),
        Number(m[6] ?? 0),
      );
    }
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** One CSV line's fields (quotes allowed). */
function csvFields(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      fields.push(field);
      field = "";
    } else field += c;
  }
  fields.push(field);
  return fields;
}

/**
 * Dates from an iCloud "Photo Details" CSV, by lowercased file name. Its
 * originalCreationDate column has a comma in it, so a row can have one field
 * more than the header; the date is then rejoined.
 */
export function appleDates(csv: string): Map<string, number> {
  const dates = new Map<string, number>();
  const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return dates;
  const header = csvFields(lines[0]!.replace(/^\uFEFF/, "")).map((h) =>
    h.trim(),
  );
  const nameAt = header.indexOf("imgName");
  const dateAt = header.indexOf("originalCreationDate");
  if (nameAt < 0 || dateAt < 0) return dates;
  for (const line of lines.slice(1)) {
    const fields = csvFields(line);
    const extra = fields.length - header.length;
    const date =
      extra > 0
        ? fields.slice(dateAt, dateAt + extra + 1).join(",")
        : (fields[dateAt] ?? "");
    const name = fields[nameAt < dateAt ? nameAt : nameAt + Math.max(0, extra)];
    const ms = parseAppleDate(date);
    if (name && ms !== null) dates.set(name.trim().toLowerCase(), ms);
  }
  return dates;
}
