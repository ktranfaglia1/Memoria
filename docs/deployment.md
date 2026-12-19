# Setting up and deploying Memoria

How to run Memoria locally, set up the Cloudflare resources, deploy the family site and the public demo, and connect the home PC. For what the project is and how it works, see the [README](../README.md).

## Local development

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

## Continuous deployment

Every push to `main` runs CI, applies new D1 migrations, and deploys the family site and then the public demo to Cloudflare Workers through GitHub Actions (`.github/workflows/deploy.yml`). Pull requests run CI only.

## One-time Cloudflare setup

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

In the GitHub repo settings, create an environment named `production` with two secrets:

- `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page.
- `CLOUDFLARE_API_TOKEN`: a custom API token limited to this account, with **Workers Scripts: Edit**, **Workers R2 Storage: Edit**, **D1: Edit**, and **Zone → Workers Routes: Edit** for the domain's zone.

The home PC agent has its own setup steps: [apps/agent/README.md](../apps/agent/README.md).

## The public demo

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
