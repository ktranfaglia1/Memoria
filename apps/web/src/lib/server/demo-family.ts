/**
 * The demo's made-up family, who are credited with its sample photos. Never
 * real people. Used by scripts/demo-seed.ts and the admin page's demo uploads.
 */
export const DEMO_FAMILY = ["Maya", "Daniel", "Nana", "Leo"] as const;

export const demoFamilyEmail = (name: string) =>
  `${name.toLowerCase()}@example.com`;
