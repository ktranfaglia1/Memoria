/** A celebration at every this-many photos: 100, 200, 300… */
export const MILESTONE_STEP = 100;

/** How long after a milestone is passed it's still celebrated. */
export const MILESTONE_FRESH_MS = 14 * 86_400_000;

/**
 * A milestone to preview (Admin → Easter eggs): any hundred up to the one
 * this library has reached, or up to 1,000 for a small one.
 */
export function previewMilestone(total: number, random = Math.random()) {
  const top = Math.max(10, Math.floor(total / MILESTONE_STEP));
  return (1 + Math.floor(random * top)) * MILESTONE_STEP;
}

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
