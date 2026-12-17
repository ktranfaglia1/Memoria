<p align="center"><img src="apps/web/public/mark.svg" width="88" alt=""></p>

<h1 align="center">Memoria</h1>

A private photo library for a small household. Phones upload photos to a cloud inbox that is always online, and a sync agent on a home PC pulls the originals onto a local drive whenever the PC is on. Nobody needs to know whether the PC is awake.

**[Try the demo →](https://demo.memoria.kyletranfaglia.top)** No account needed: a copy of the app filled with sample photos, where you can favorite, comment, make albums, rotate and delete photos. Everything resets every night.

> **Status:** Phase 2 (household MVP) in progress: gallery, viewer, albums, admin page and the home-screen app are built; backups to the WD drive are next.

## How it works

```
iPhone (installable web app)
   │ 1. send each photo's SHA-256; duplicates are skipped
   │ 2. send the photo; R2 rejects it if the hash doesn't match
   ▼
API on Cloudflare Workers ─── D1 database (users, allowlist, photo status)
   │
   ▼
R2 bucket (inbox for originals + permanent thumbnails)
   ▲
   │ 3. sync agent on the home PC, when it is on:
   │    download → verify SHA-256 → save to disk → verify again → mark saved
Home PC library drive (permanent originals) → weekly encrypted backup
```

- Originals leave the cloud only once they are on the library drive **and** in a backup.
- Thumbnails stay in R2, so the gallery works while the PC is off.
- The home PC only makes outgoing requests; nothing on it is exposed to the internet.

## Installing on iPhone

Open the site in Safari, sign in, then tap **Share → Add to Home Screen**. Memoria then opens full screen from its own icon. A small service worker (`public/sw.js`) only shows an offline page when there's no connection; it never caches photos, pages or API responses.

## Repository layout

| Path                  | What it is                                                 |
| --------------------- | ---------------------------------------------------------- |
| `apps/web`            | Astro site + API, deployed to Cloudflare Workers           |
| `apps/agent`          | Node.js sync agent for the home Windows PC                 |
| `packages/shared`     | Types and Zod schemas shared by the web app, API and agent |
| `apps/web/migrations` | D1 database migrations (SQL), applied on every deploy      |

## Tech stack

Astro 7 · React 19 · Tailwind CSS 4 · TypeScript · Cloudflare Workers, D1 and R2 · Zod · Vitest · GitHub Actions · pnpm workspaces

## Development

Requires Node 26 (`nvm use`) and pnpm 12.

```bash
pnpm install
cd apps/web
cp .dev.vars.example .dev.vars                           # then fill it in
pnpm exec wrangler d1 migrations apply memoria --local   # after every new migration
pnpm dev                                                 # http://localhost:4321
```

Local development runs in Cloudflare's own runtime (workerd), with local copies of D1 and R2 stored in `apps/web/.wrangler/`. `GET /api/health` confirms that both are reachable.

| Command       | What it does                                                           |
| ------------- | ---------------------------------------------------------------------- |
| `pnpm dev`    | Run the web app locally                                                |
| `pnpm verify` | Type check, lint, format check, tests, build. Run before every commit. |
| `pnpm test`   | Unit tests (Vitest)                                                    |
| `pnpm format` | Apply Prettier                                                         |

## Deployment

Every push to `main` runs CI, applies new D1 migrations, and deploys the family site and then the public demo to Cloudflare Workers through GitHub Actions (`.github/workflows/deploy.yml`). Pull requests run CI only.

### One-time Cloudflare setup

```bash
cd apps/web
pnpm exec wrangler login
pnpm exec wrangler r2 bucket create memoria
pnpm exec wrangler d1 create memoria       # copy the printed database_id into wrangler.jsonc
pnpm exec wrangler d1 migrations apply memoria --remote
pnpm run deploy                            # first deploy also attaches the custom domain
```

Set the production secrets (each command prompts for the value):

```bash
pnpm exec wrangler secret put BETTER_AUTH_SECRET     # random: openssl rand -base64 32
pnpm exec wrangler secret put GOOGLE_CLIENT_ID
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET
```

The Google OAuth client is a "Web application" client in Google Cloud Console with these redirect URIs: `https://memoria.kyletranfaglia.top/api/auth/callback/google` and `http://localhost:4321/api/auth/callback/google`.

Allow a Google account to sign in (addresses live only in D1, never in this repo):

```bash
pnpm exec wrangler d1 execute memoria --remote --command "INSERT INTO allowed_emails (email, role) VALUES ('someone@gmail.com', 'admin')"
```

Weekly backup reminder email (Sundays 6 pm New York, to every admin in `allowed_emails`, only when photos are waiting to be backed up): in the Cloudflare dashboard, open the domain → **Email** → **Email Routing**, enable it (this adds MX and SPF records; the domain must not use email elsewhere), then under **Destination addresses** add each admin's address and confirm the verification email. Admin → Backups → **Send test email** checks it.

The home PC agent has its own setup steps: [apps/agent/README.md](apps/agent/README.md).

### The public demo

The demo is the same code deployed as a second Worker, `memoria-demo` (the `demo` environment in `wrangler.jsonc`), at `demo.memoria.kyletranfaglia.top`. It has its own D1 database and R2 bucket and none of the family site's other bindings: no home PC, no email. Nothing in it can reach the family library or the PC. Visitors enter as anonymous guests (Better Auth's anonymous plugin, loaded only there). The demo can't upload or run anything admin, but shows those parts as a tour: the Upload page lets a guest pick photos and makes their thumbnails on the device, then stops before anything is sent ("Stranger danger!"); the Admin page and the home-PC pill show made-up sample data, built from the clock alone (`apps/web/src/lib/server/demo-sample.ts`), with every button switched off. Guests don't affect each other: a guest's albums, favorites, comments and deletions are theirs alone (`guest_marks`), and a photo they rotate is only turned in their browser (`apps/web/src/lib/client/guest-turns.ts`), never in what's saved. At 08:00 UTC everything visitors did is undone.

Astro builds the Wrangler config, so pick the environment when building (`CLOUDFLARE_ENV=demo`), not with `--env`:

```bash
cd apps/web
pnpm exec wrangler r2 bucket create memoria-demo
pnpm exec wrangler d1 create memoria-demo   # copy the database_id into env.demo in wrangler.jsonc
pnpm exec wrangler secret put BETTER_AUTH_SECRET --env demo   # a different random value
pnpm run deploy:demo
pnpm demo:seed ~/path/to/sample-photos --remote
```

`demo:seed` re-encodes every image, which drops its location, camera and other metadata except the date it was taken. It renames each one `photo-001.jpg` and so on, and makes an album from each subfolder. Then it replaces everything in the demo. To add photos one at a time, from a phone, use Admin → Demo on the family site: it redraws each photo in the browser (so its location and camera details never leave the phone), and shows how many photos the demo has, a way to remove photos, **Add sample activity** (the made-up family makes albums, favorites and comments from the photos there), and **View as a guest**, which opens the demo with a link back. For that page the family Worker also has the demo's database and bucket (`DEMO_DB`, `DEMO_BUCKET`). This access is one-way and admin-only: only `apps/web/src/lib/server/demo-library.ts` uses them, only from admin pages and routes, and the demo still has no binding to anything of the family's. To try the demo locally, run `pnpm demo:seed <folder> --local`, then `CLOUDFLARE_ENV=demo pnpm dev`, with `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL=http://localhost:4321` in `apps/web/.dev.vars.demo`.

Then, in the GitHub repo settings, create an environment named `production` with two secrets:

- `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page.
- `CLOUDFLARE_API_TOKEN`: a custom API token limited to this account, with **Workers Scripts: Edit**, **Workers R2 Storage: Edit**, **D1: Edit**, and **Zone → Workers Routes: Edit** for the domain's zone.

## Security

- Only allowlisted Google accounts can sign in. Every route except `/sign-in` and `/api/health` needs a session; the agent's routes need its token, and only the token's hash is stored.
- Photos pass through the Worker into a private R2 bucket. There are no R2 access keys and no public bucket URLs.
- No secrets live in this repository. Production secrets are Workers secrets (`wrangler secret put`); local ones go in `apps/web/.dev.vars` (git-ignored; see `.dev.vars.example`).
- Deploy credentials exist only in the `production` GitHub environment, used only by pushes to `main`.
- Third-party GitHub Actions are pinned to commit SHAs, and Dependabot proposes updates after a 7-day cooldown.
- Resource IDs in `wrangler.jsonc` are not secrets; using them requires an API token.
- The public demo is a separate Worker with its own database and bucket of sample photos, and no binding to the family library, the home PC or email. Its middleware allows only a short list of changes (`apps/web/src/lib/server/demo-rules.ts`).

## License

[MIT](LICENSE)
