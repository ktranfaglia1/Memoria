/** What the Photos page's line under its heading says. */
export interface Span {
  count: number;
  videos: number;
  /** The year of the oldest photo shown. */
  since: number | null;
}

const plural = (n: number, word: string) =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/**
 * "59 photos and 2 videos, going back to 2017" for the whole library;
 * "3 favorites" or "12 photos added by Mom" under a filter. Null when
 * there's nothing to count (the empty state says so instead).
 */
export function summaryLine(
  span: Span,
  filter: { favorites?: boolean; byName?: string; search?: string },
  thisYear: number,
): string | null {
  if (span.count === 0) return null;
  const photos = span.count - span.videos;
  const what = filter.favorites
    ? plural(span.count, "favorite")
    : span.videos === 0
      ? plural(photos, "photo")
      : photos === 0
        ? plural(span.videos, "video")
        : `${plural(photos, "photo")} and ${plural(span.videos, "video")}`;
  const by = filter.byName ? ` added by ${filter.byName}` : "";
  const matching = filter.search ? ` matching “${filter.search}”` : "";
  const since =
    span.since && span.since < thisYear ? `, going back to ${span.since}` : "";
  return `${what}${by}${matching}${since}`;
}
