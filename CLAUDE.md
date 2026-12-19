# Memoria

Private household photo library. Public repo: never commit secrets, real photos, personal emails, or family names.

## Layout

- `apps/web`: Astro 7 (`output: "server"`) on Cloudflare Workers via `@astrojs/cloudflare`. The Worker entry is `src/worker.ts` (Astro's `handle`, the cron `scheduled` handler for daily tidying and the Sunday reminder, and the `HomePc` Durable Object class). Bindings come from `import { env } from "cloudflare:workers"` (`env.DB` = D1, `env.BUCKET` = R2); `Astro.locals.runtime` no longer exists.
- `apps/agent`: Node 26 sync agent for the home Windows PC. `src/index.ts` does one sync pass and exits; `src/live.ts` stays running with one outgoing WebSocket to `/api/agent/live` (the `HomePc` Durable Object, `src/lib/server/home-pc.ts`), syncing on each connection, when someone presses Save them now, and once a batch of uploads is done (`sync-soon.ts`), and uploading originals people ask to see. Each sync pass also copies photos imported on the site (Admin → Import, status `importing`) from `importDir` into the library (`src/imports.ts`). No polling of the server, and nothing on the PC accepts incoming connections. Runs TypeScript directly (type stripping), so use only erasable syntax and `.ts` import extensions.
- `packages/shared`: Zod schemas and types used by both. Shared logic gets Vitest tests next to it (`*.test.ts`).

## Commands

- `pnpm verify`: check + lint + format check + tests + build. Run before every commit.
- `pnpm dev`: local dev in workerd with local D1/R2 in `apps/web/.wrangler/`. Needs `apps/web/.dev.vars` (from `.dev.vars.example`) and `pnpm exec wrangler d1 migrations apply memoria --local` in `apps/web` after each new migration.
- `pnpm run deploy`, never `pnpm deploy` (a built-in pnpm command). Production deploys normally go through GitHub Actions on push to `main`.
- Versions are `MAJOR.MINOR.N`: the deploy workflow works out `N` (pushes to `main` since the root `package.json` version line changed, `apps/web/scripts/version.ts`) and the account menu shows it. Never bump it per release; edit that line only to raise MAJOR or MINOR.
- After changing `wrangler.jsonc`, rerun `pnpm --filter @memoria/web cf-typegen` (`check` and `dev` do this too).

## Rules

- Schema changes go in a new numbered file in `apps/web/migrations/`; never edit an applied migration. Migrations are hand-written SQL; update `apps/web/src/lib/server/schema.ts` (Drizzle) to match.
- `src/middleware.ts` requires a session everywhere except `/sign-in`, `/api/health` (ok/error only), `/api/auth/*` (Better Auth), and `/api/agent/*`, where every route must call `requireAgent()` first.
- Admin-only pages and actions check `roleOf(db, email) === "admin"` (`src/lib/server/admin.ts`) and return 404 otherwise; their POST handlers also check the `Origin` header.
- Sign-in is Google only, gated by the `allowed_emails` table (`validateUserInfo` in `auth.ts`). Never put real email addresses in code, tests or seeds.
- The sync agent must never overwrite a different file, and marks a photo saved only after re-reading it from disk and matching its SHA-256. Cloud originals are deleted only by `recordBackup` (`src/lib/server/backups.ts`), for photos a backup report confirmed (`backed_up_at` set) that already have their thumbnail and preview, by the trash purge (`src/lib/server/trash.ts`) for photos in Recently deleted for 30 days, or by `expireRestored` (`src/lib/server/restores.ts`) for backed-up originals the PC sent back on request a day earlier. The agent never deletes a file on the PC: originals of purged photos are moved into `Removed from Memoria`. It only reads `importDir`, and refuses import paths that lead outside it (`isImportPath`, plus a `realpath` check).
- Deleted photos (`deleted_at` set) must stay out of everything people browse: filter with `visible()` from `gallery.ts`.
- D1 refuses a statement with more than 100 bound values or an expression more than 100 deep, and local dev doesn't check the first. Look up lists of ids or hashes 50 at a time, split multi-row inserts, and nest long OR chains. The gallery's sort expression must match `photos_sort_idx` (migration 0017) exactly.
- Secrets: `wrangler secret put` in production, `apps/web/.dev.vars` locally (git-ignored). Only `*.example` files are committed.
- Pages are sent with a Content Security Policy (`security.csp` in `astro.config.mjs`): only Memoria's own scripts, files and requests. `pnpm dev` doesn't send it, so check anything that loads from a new place, or uses an inline script or a worker, with `pnpm preview`. The one `is:inline` script is `src/lib/client/first-theme.js`, allowed by its hash. Shared schemas import `z` from `packages/shared/src/zod.ts`, which stops Zod from generating code.
- Keep the Cloudflare Images binding and KV sessions off (`imageService: "passthrough"`, `session: false`); they add resources we don't use.
- New dependencies: prefer releases at least a few days old. Don't add `minimumReleaseAgeExclude` entries to bypass pnpm's release-age check.
- GitHub Actions: pin third-party actions to a commit SHA with the tag in a comment; deploy secrets only in the `production` environment.
- The public demo is this code as a second Worker (`env.demo` in `wrangler.jsonc`, built with `CLOUDFLARE_ENV=demo`; `isDemo` in `src/lib/server/demo.ts`). It must never get a binding to the family library, the home PC or email. In it, the middleware allows only the changes in `demo-rules.ts`. Add a new change there only if a guest should be able to make it, and keep one guest's content and changes from reaching other guests (`mineOrSample`, `guest_marks`). Guests' totals and pace are capped in `demo-limits.ts`. Access is one-way: the family Worker has the demo's database and bucket (`DEMO_DB`, `DEMO_BUCKET`), the demo has nothing of the family's. Only `src/lib/server/demo-library.ts` may use them, called only from admin-only pages and routes (Admin → Demo: `src/pages/admin/demo.astro`, `src/pages/api/admin/demo/`, the admin page's count). It must never read the family library, and it stores only re-encoded JPEGs with no metadata (`readJpeg` checks).
- The implementation plan lives in a Claude doc, not in this repo.
