/**
 * The demo's made-up family, who are credited with its sample photos. Never
 * real people. Used by scripts/demo-seed.ts and the admin page's demo uploads.
 *
 * Memoria is Latin for memory, and in Greek myth Mnemosyne is memory itself,
 * mother of the Muses. Clio, Muse of history, keeps the family's archive;
 * Apollo, god of light (what photos are made of) and leader of the Muses, is
 * the other admin; Thalia, Muse of comedy, writes the jokes in the comments.
 * Order matters: demo-activity.ts and demo-sample.ts give each a part by
 * position. Renaming them on the live demo: scripts/demo-rename.sql.
 */
export const DEMO_FAMILY = ["Clio", "Apollo", "Mnemosyne", "Thalia"] as const;

export const demoFamilyEmail = (name: string) =>
  `${name.toLowerCase()}@example.com`;
