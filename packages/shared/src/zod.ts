import { z } from "zod";

// Zod normally speeds itself up by making code from text. The site's security
// policy forbids that (apps/web/astro.config.mjs), and the browser would report
// every attempt, so it's turned off before any schema is made.
z.config({ jitless: true });

export { z };
