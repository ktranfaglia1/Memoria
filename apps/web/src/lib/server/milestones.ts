/** Library sizes worth a celebration. */
export const MILESTONES = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000];

/** How long after a milestone is passed it's still celebrated. */
export const MILESTONE_FRESH_MS = 14 * 86_400_000;

/** The biggest milestone a library of `total` photos has reached, if any. */
export function milestoneFor(total: number): number | null {
  return MILESTONES.findLast((mark) => total >= mark) ?? null;
}

/**
 * The milestone reached by `total` photos but not by the `before` that had
 * arrived at the start of the window, if any.
 */
export function crossedSince(total: number, before: number): number | null {
  const mark = milestoneFor(total);
  return mark !== null && before < mark ? mark : null;
}
