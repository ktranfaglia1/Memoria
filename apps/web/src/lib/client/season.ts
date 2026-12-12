/**
 * The seasonal calendar: which little show plays (once a day, for a few
 * seconds) on a given New York date. See the Seasonal component.
 */

export type Season =
  | "christmas"
  | "winter"
  | "new-year"
  | "valentines"
  | "st-patricks"
  | "spring"
  | "easter"
  | "summer"
  | "july-4"
  | "autumn"
  | "halloween"
  | "late-autumn"
  | "thanksgiving";

export const SEASONS: readonly Season[] = [
  "christmas",
  "winter",
  "new-year",
  "valentines",
  "st-patricks",
  "spring",
  "easter",
  "summer",
  "july-4",
  "autumn",
  "halloween",
  "late-autumn",
  "thanksgiving",
];

/** How each season reads in the account menu. */
export const SEASON_NAMES: Record<Season, string> = {
  christmas: "Christmas lights",
  winter: "Winter snow",
  "new-year": "New Year's fireworks",
  valentines: "Valentine's hearts",
  "st-patricks": "St. Patrick's shamrocks",
  spring: "Spring blossoms",
  easter: "Easter eggs",
  summer: "Summer bubbles",
  "july-4": "Fourth of July fireworks",
  autumn: "Autumn leaves",
  halloween: "Halloween",
  "late-autumn": "Late autumn leaves",
  thanksgiving: "Thanksgiving",
};

/** localStorage: "1" when this device has the daily show turned off. */
export const SEASON_OFF_KEY = "memoria:season-off";

/**
 * Window event that plays a show now (the account menu's Play button);
 * `detail` may name a season to preview instead of today's.
 */
export const SEASON_PLAY_EVENT = "memoria:season-play";

export interface SeasonDay {
  season: Season;
  /** Words shown in the middle for the day, if any. */
  message?: string;
  /** Christmas Eve and Day: a sleigh crosses the sky. */
  sleigh?: boolean;
  /** Deep winter (January to March): a snowman peeks up from the bottom. */
  snowman?: boolean;
}

/** A calendar date; `month` is 1–12. */
export interface Day {
  year: number;
  month: number;
  day: number;
}

/** Easter Sunday in the Western calendar (the anonymous Gregorian algorithm). */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/** The day of November that is its fourth Thursday (US Thanksgiving). */
export function thanksgivingDay(year: number): number {
  const firstWeekday = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0 = Sunday
  const firstThursday = 1 + ((4 - firstWeekday + 7) % 7);
  return firstThursday + 21;
}

/** What plays on this date. */
export function seasonFor({ year, month, day }: Day): SeasonDay {
  const md = month * 100 + day; // 1225 = December 25th
  const easter = easterSunday(year);

  if (md >= 1201 && md <= 1226)
    return { season: "christmas", sleigh: md >= 1224 && md <= 1225 };
  if (md >= 1227 && md <= 1230) return { season: "winter" };
  if (md === 1231) return { season: "new-year" };
  if (md === 101) return { season: "new-year", message: "Happy New Year!" };
  if (md === 214) return { season: "valentines" };
  if (md === 317) return { season: "st-patricks" };
  if (month === easter.month && day === easter.day) return { season: "easter" };
  if (md <= 319) return { season: "winter", snowman: true };
  if (md <= 620) return { season: "spring" };
  if (md === 704) return { season: "july-4" };
  if (md <= 921) return { season: "summer" };
  if (md <= 1024) return { season: "autumn" };
  if (md <= 1031) return { season: "halloween" };
  if (month === 11 && day === thanksgivingDay(year))
    return { season: "thanksgiving", message: "Grateful for these memories" };
  return { season: "late-autumn" };
}

/** The date and hour in New York, where the family is. */
export function newYorkNow(now: Date = new Date()): Day & { hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
  };
}

/** "2026-12-11": the key that says a day's show already played. */
export const dayKey = ({ year, month, day }: Day) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** The biggest library milestone this device has celebrated (Milestone.tsx). */
export const MILESTONE_KEY = "memoria:milestone";
