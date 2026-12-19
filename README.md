<p align="center"><img src="apps/web/public/mark.svg" width="88" alt="Memoria logo"></p>

<h1 align="center">Memoria</h1>

**A private photo library for my family: everyone uploads from their phone, and every original ends up on a home PC with tested, verified backups.**

[Try the live demo](https://demo.memoria.kyletranfaglia.top) · [Case study on my portfolio](https://kyletranfaglia.top/projects/memoria)

<p align="center"><img src="docs/gallery.jpg" alt="Memoria's photo grid in the demo, with a Your 2026 in photos card, filters by person, and photos grouped by month" width="900"></p>

Memoria is one shared place for a household's photos and videos. Everyone in the family adds them from a phone or computer, then browses, favorites, comments on and organizes them together. I designed and built all of it: the web app, the API and database, the sync agent on the home PC, the backups, and the public demo.

The hard constraint was the home PC. It's where the originals should live, but it isn't always on, and nobody should have to think about whether it is. So Memoria puts an always-on **cloud inbox** in front of it: uploads land in the cloud right away, and the PC collects them whenever it's awake. The rule behind the whole design is that **a photo is never in fewer than two verified places.**

The demo needs no account. It's a copy of the app filled with sample photos and a made-up family, where you can favorite, comment, make albums, rotate and delete photos. Everything resets every night.

## Features

- **A shared library:** photos and videos grouped by month, filters by who added them, search by date, name, person, album or comment, and an "On this day" row.
- **Family features:** albums, favorites and comments for each person, a slideshow for the TV, and a year in review every January.
- **An app on the home screen:** it installs from Safari or Chrome as a full-screen app with a tab bar and pinch to zoom, with no App Store involved. Light and dark themes follow the device unless someone picks one.
- **Uploads that recover:** files are hashed on the device so duplicates are skipped, and large files go up in resumable chunks with retries and a stall watchdog, pausing while the phone is offline.
- **Big imports:** an admin can bring in a whole Google Photos or iCloud export on the PC, so years of photos arrive without passing through the cloud.
- **Deleting is reversible:** deleted photos wait 30 days in Recently deleted.
- **An admin page:** shows whether the PC is on, its recent syncs, the last backup and test restore, how full the cloud inbox is, and any upload problems.

<p align="center"><img src="docs/phone.jpg" alt="Three phone screens: the photo grid with a tab bar, the full-screen viewer showing a dog's first birthday, and a year-in-review slide charting the busiest month" width="700"></p>

## How it works

```
Phone or computer (installable web app)
   │ 1. hash each file (SHA-256) on the device; skip anything already in the library
   │ 2. upload it; the bucket rejects a file whose hash doesn't match
   │ 3. make thumbnails on the device, so new photos show up for everyone at once
   ▼
API on Cloudflare Workers ── D1 database (people, albums, comments, photo status)
   │                     └── Durable Object holding the home PC's live connection
   ▼
R2 bucket (inbox for originals + permanent thumbnails and previews)
   ▲
   │ 4. sync agent on the home PC, when it is on:
   │    download → verify SHA-256 → save to disk → read back → verify again → mark saved
Home PC library drive (permanent originals)
   │ 5. encrypted restic backup to an external drive, confirmed photo by photo
   ▼
   6. only then is the cloud original deleted
```

- **Two verified copies first.** A cloud original is deleted only after the PC has saved it, re-read it and matched its hash, and a backup has confirmed it holds that exact file.
- **The gallery never depends on the PC.** Thumbnails and previews stay in R2, so browsing works while the PC is off.
- **The PC dials out, never in.** Its agent keeps one outgoing WebSocket open to a Durable Object, which lets the site show whether the PC is on, ask it to sync once a batch of uploads is done, and fetch an original that's only on the drive. There's no polling, and no port open at home.
- **The agent never overwrites or deletes.** It won't replace a different file with the same name, and photos removed for good are moved to a "Removed from Memoria" folder.
- **Backups are tested, not assumed.** A one-click test restore brings back random photos and checks their hashes. The database is copied to the drive weekly, and a copy is kept only after it loads cleanly into an empty database.

## Security and the public demo

- Only allowlisted Google accounts can sign in. Every route except sign-in and a health check needs a session, admin pages check the role on the server, and every page is sent with a strict Content Security Policy.
- The home PC agent has its own token, and only the token's hash is stored.
- Photos pass through the Worker into a private R2 bucket. There are no R2 access keys and no public bucket URLs.
- No secrets live in this repository. Deploy credentials exist only in a protected GitHub environment, third-party Actions are pinned to commit SHAs, and Dependabot proposes updates after a 7-day cooldown.
- The demo is the same code deployed as a **second Worker** with its own database and bucket, and no connection to the family library, the home PC or email. Visitors enter as anonymous guests, a short allowlist decides what a guest can change (`apps/web/src/lib/server/demo-rules.ts`), and each guest's albums, favorites, comments and deletions are kept apart from every other guest's. Guest totals and request rates are capped, and a nightly job puts everything back.

## Tech stack

- **TypeScript** throughout, in a **pnpm** workspace
- **Astro** (server-rendered) and **React** for the web app, styled with **Tailwind CSS**
- **Cloudflare Workers** for hosting and the API, **D1** (SQLite, through **Drizzle**) for records, **R2** for files, and a **Durable Object** for the home PC's connection
- **Better Auth** for Google sign-in, limited to an allowlist kept in the database
- **Node.js** for the home PC sync agent, which runs TypeScript directly, and **restic** for encrypted, verifiable backups
- **Zod** schemas shared by the browser, the API and the agent, so a change to a request's shape is checked everywhere at once
- **Vitest**, ESLint and Prettier in **GitHub Actions** on every pull request. Each push to `main` deploys the family site and the demo and gets the next version number automatically.

## Running from source

Requires Node 26 (`nvm use`) and pnpm 12.

```bash
pnpm install
cd apps/web
cp .dev.vars.example .dev.vars                           # then fill it in
pnpm exec wrangler d1 migrations apply memoria --local   # after every new migration
pnpm dev                                                 # http://localhost:4321
```

Local development runs in Cloudflare's own runtime (workerd), with local copies of D1 and R2. `pnpm verify` runs the type check, lint, format check, tests and build.

- [docs/deployment.md](docs/deployment.md): Cloudflare setup, secrets, Google sign-in, deploying the family site and the public demo, and seeding the demo.
- [apps/agent/README.md](apps/agent/README.md): installing the sync agent on the home PC, backups, test restores, imports and restoring the database.

## Repository structure

```
├── apps/
│   ├── web/              # Astro site + API, deployed to Cloudflare Workers
│   │   ├── src/pages/    # Pages and API routes
│   │   ├── src/lib/      # Client and server logic, with Vitest tests next to it
│   │   └── migrations/   # D1 database migrations (SQL), applied on every deploy
│   └── agent/            # Node.js sync agent for the home Windows PC
├── packages/
│   └── shared/           # Types and Zod schemas shared by the web app, API and agent
└── docs/                 # Setup and deployment guide, screenshots
```

## Author

**[Kyle Tranfaglia](https://github.com/ktranfaglia1)**: design and development. Built with Claude Code as a coding agent, under my own design decisions, reviews and tests.

## License

[MIT](LICENSE)
