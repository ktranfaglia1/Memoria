const DAY = 24 * 60 * 60 * 1000;

/** "Just now", "12 min ago", "3 hr ago", "Yesterday", "Mar 3", "Mar 3, 2021". */
export function whenWritten(time: number, now = Date.now()): string {
  const ago = now - time;
  if (ago < 60_000) return "Just now";
  if (ago < 60 * 60_000) return `${Math.floor(ago / 60_000)} min ago`;
  const date = new Date(time);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (time >= today.getTime())
    return `${Math.floor(ago / (60 * 60_000))} hr ago`;
  if (time >= today.getTime() - DAY) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}

const HOUR = 60 * 60 * 1000;
const dayFormat = (withYear: boolean) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    // The family's clock, so the server and the browser agree.
    timeZone: "America/New_York",
  });

/**
 * How long ago, in a few characters: "just now", "12 min ago", "3hrs ago",
 * "1 day ago", "4 days ago", then "Nov 27" (or "Nov 27, 2025").
 * The same answer on the server and in the browser for the same `now`.
 */
export function ago(time: number, now = Date.now()): string {
  const since = Math.max(0, now - time);
  if (since < 60_000) return "just now";
  if (since < HOUR) return `${Math.floor(since / 60_000)} min ago`;
  if (since < 24 * HOUR) {
    const hours = Math.floor(since / HOUR);
    return `${hours}hr${hours === 1 ? "" : "s"} ago`;
  }
  if (since < 2 * DAY) return "1 day ago";
  if (since < 7 * DAY) return `${Math.floor(since / DAY)} days ago`;
  const withYear =
    new Date(time).getUTCFullYear() !== new Date(now).getUTCFullYear();
  return dayFormat(withYear).format(time);
}

/**
 * When a batch was added: "Today, 2:14 PM", "Yesterday, 9:05 AM",
 * "Mon, Dec 7, 6:30 PM", with the year once it isn't this one. The family's
 * clock, so the server can write it.
 */
export function sessionTime(time: number, now = Date.now()): string {
  const timeZone = "America/New_York";
  const day = (at: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(
      at,
    );
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(time);
  const daysAgo = Math.round(
    (Date.parse(day(now)) - Date.parse(day(time))) / DAY,
  );
  if (daysAgo === 0) return `Today, ${clock}`;
  if (daysAgo === 1) return `Yesterday, ${clock}`;
  const thisYear = day(time).slice(0, 4) === day(now).slice(0, 4);
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(thisYear ? {} : { year: "numeric" }),
  }).format(time);
  return `${date}, ${clock}`;
}
