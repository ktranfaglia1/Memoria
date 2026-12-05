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
