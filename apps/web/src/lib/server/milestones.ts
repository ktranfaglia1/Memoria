/** A celebration at every this-many photos: 100, 200, 300… */
export const MILESTONE_STEP = 100;

/** How long after a milestone is passed it's still celebrated. */
export const MILESTONE_FRESH_MS = 14 * 86_400_000;

/** The biggest milestone a library of `total` photos has reached, if any. */
export function milestoneFor(total: number): number | null {
  const mark = Math.floor(total / MILESTONE_STEP) * MILESTONE_STEP;
  return mark > 0 ? mark : null;
}

/**
 * The milestone reached by `total` photos but not by the `before` that had
 * arrived at the start of the window, if any.
 */
export function crossedSince(total: number, before: number): number | null {
  const mark = milestoneFor(total);
  return mark !== null && before < mark ? mark : null;
}
