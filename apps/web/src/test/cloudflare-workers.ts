/**
 * Stands in for the Worker runtime's "cloudflare:workers" module in Vitest
 * (vitest.config.ts): an empty env, as on the family site with nothing bound.
 */
export const env: Partial<Env> = {};
