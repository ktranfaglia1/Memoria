import {
  DatesResponse,
  MAX_SELECTED_IDS,
  MAX_STATUS_IDS,
  PhotoStatuses,
  type DatesRequest,
  type GalleryPhoto,
} from "@memoria/shared";

export type DateChange = DatesRequest["change"];

/** Corrects photos' dates. Returns how many changed. Throws on failure. */
export async function changeDates(
  photoIds: string[],
  change: DateChange,
): Promise<number> {
  let changed = 0;
  for (let i = 0; i < photoIds.length; i += MAX_SELECTED_IDS) {
    const response = await fetch("/api/photos/dates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        photoIds: photoIds.slice(i, i + MAX_SELECTED_IDS),
        change,
      } satisfies DatesRequest),
    });
    if (!response.ok) throw new Error(`dates: ${response.status}`);
    changed += DatesResponse.parse(await response.json()).changed;
  }
  return changed;
}

/** Photos as they are on the server now. */
export async function freshPhotos(ids: string[]): Promise<GalleryPhoto[]> {
  const found: GalleryPhoto[] = [];
  for (let i = 0; i < ids.length; i += MAX_STATUS_IDS) {
    const some = ids.slice(i, i + MAX_STATUS_IDS).join(",");
    const response = await fetch(`/api/photos/status?ids=${some}`);
    if (!response.ok) throw new Error(`status: ${response.status}`);
    found.push(...PhotoStatuses.parse(await response.json()).photos);
  }
  return found;
}

const two = (n: number) => String(n).padStart(2, "0");

/** A time as date and time fields show it, on this device's clock. */
export function toFields(time: number): { day: string; clock: string } {
  const d = new Date(time);
  const year = String(d.getFullYear()).padStart(4, "0");
  return {
    day: `${year}-${two(d.getMonth() + 1)}-${two(d.getDate())}`,
    clock: `${two(d.getHours())}:${two(d.getMinutes())}`,
  };
}

/** The time two such fields say, or null if they don't make one. */
export function fromFields(day: string, clock: string): number | null {
  const date = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day);
  const time = /^(\d\d):(\d\d)/.exec(clock || "12:00");
  if (!date || !time) return null;
  const [year, month, dayOfMonth] = date.slice(1).map(Number) as number[];
  const at = new Date(
    year!,
    month! - 1,
    dayOfMonth,
    Number(time[1]),
    Number(time[2]),
  );
  // Years below 100 would turn into 1900s; none of those are real anyway.
  return at.getFullYear() === year && at.getMonth() === month! - 1
    ? at.getTime()
    : null;
}
