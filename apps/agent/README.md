# Memoria sync agent

Runs on the home Windows PC. A sync pass asks the API for photos waiting in the cloud inbox, downloads each one, checks its SHA-256, saves it to the library folder and reports it as saved.

It runs in two ways:

- **Live mode** (`pnpm --filter @memoria/agent live`, the usual way): stays running and keeps one outgoing WebSocket open to the site. The site then shows the home computer as on, its **Save them now** button starts a sync, and people can bring back an original (or play a video) that is only on the drive. It syncs each time it connects, so starting up and waking from sleep are covered, and the site asks it to sync 15 minutes after the last of a batch of uploads (at most two hours after the first; `src/lib/server/sync-soon.ts` in the web app). It sends a small ping every 30 seconds; there's no polling for work.
- **One pass** (`pnpm --filter @memoria/agent sync`): syncs once and exits. Handy for testing, and as a fallback.

The PC only makes outgoing connections; nothing on it is exposed to the internet.

## What it writes

```
<libraryDir>/
  Photos/2026/2026-11-27_<id>.heic        the original, byte for byte
  Photos/2026/2026-11-27_<id>.heic.json   sidecar: hash, original name, dates
  Photos/Memoria database/memoria-2026-12-20-0412.sql.gz
                                          weekly copy of the site's database
  Removed from Memoria/Photos/...         originals of photos deleted in Memoria
                                          (after 30 days in Recently deleted)
  .memoria-tmp/                           in-progress downloads (safe to ignore)
  .memoria-agent.lock                     present while a run is in progress
```

Photos are filed by the date taken from their EXIF data, or by the upload date when they have none.

## Safety rules

- A photo counts as saved only after the file on disk is read back and its SHA-256 matches the upload.
- An existing file with different contents is never overwritten.
- If the PC crashes or goes offline partway through, the next run finishes the job; nothing is lost or saved twice.
- Only one run works at a time. A second run that starts meanwhile exits straight away, and a lock left by a crashed run is taken over.
- If the network isn't up yet (common right after a wake), the run retries for about 8 minutes before giving up until the next run.
- The cloud copy is kept until a backup on the WD drive is confirmed to hold the photo (see Backups).
- The agent never deletes a file. When a photo is removed from Memoria for good, its original and sidecar are moved into `Removed from Memoria` (outside `Photos`, so new backups skip it); empty that folder yourself when you're sure.
- When someone asks for an original that is only on the drive, the agent only reads it: it checks the file's size and SHA-256 against what was saved and uploads a copy, which the site removes from the cloud again a day later.

## Setup on Windows

1. Install Node.js 26 and pnpm 12, clone the repo, and run `pnpm install`.
2. Create a token, then run the command it prints (from `apps/web`) to register its hash:
   ```
   pnpm --filter @memoria/agent token:new home-pc
   ```
3. Copy `config.example.json` to `config.json` (git-ignored) and fill in `libraryDir` and `token`.
4. Test one run: `pnpm --filter @memoria/agent sync`
5. Create the scheduled task (Task Scheduler → **Create Task**, not "Create Basic Task"). If you already have the one-pass `Memoria Agent` task, open its **Properties** and change it to match instead of making a second one:
   - **General:** name it `Memoria Agent`. Choose **Run whether user is logged on or not** and tick **Do not store password** (the agent only uses local files and outgoing connections).
   - **Triggers:** **At startup**, with **Delay task for: 1 minute**. (A wake-from-sleep trigger isn't needed: the agent notices the wake itself, reconnects and syncs. If an older setup has one, it's harmless.)
   - **Actions:** Start a program → `scripts\run-live.cmd` in this folder (full path).
   - **Conditions:** untick **Start the task only if the computer is on AC power**.
   - **Settings:** untick **Stop the task if it runs longer than** (it is meant to keep running); tick **If the task fails, restart every** 1 minute, up to 999 times; **If the task is already running:** Do not start a new instance.
   - Right-click the task → **End** (if it's running), then **Run**. The site's Upload page should then say the home computer is on.

`scripts\run-agent.cmd` (one pass, then exit) is still there for testing or if you ever want to go back to the old way.

Logs go to `%LOCALAPPDATA%\Memoria\agent.log`. After each run the agent also sends a short summary (saved, failed, and any error messages) to the server, shown on the site's admin page.

## Backups to the WD drive

Backups use [restic](https://restic.net): encrypted, deduplicated snapshots of the library's `Photos` folder on the external WD drive. Each run backs up new photos, confirms that each new photo is in the snapshot (same path and size, after checking its SHA-256 on the library drive), and reports them. The server then deletes their cloud originals; a photo whose file is missing or changed is skipped and kept in the cloud.

One-time setup:

1. Install restic: `winget install restic.restic` (then open a new terminal).
2. Add `"backupRepo": "E:\\MemoriaBackup"` to `config.json`, using the WD drive's letter.
3. Make a desktop shortcut to `scripts\backup-now.cmd` named **Back up now**, and one to `scripts\test-restore.cmd` named **Test restore**.
4. Plug in the WD drive and double-click **Back up now**. The first run creates the repository and a random password in `%LOCALAPPDATA%\Memoria\backup-password.txt`, and shows it once: **save it in your password manager**. Without it, the backup can't be opened.

Then back up weekly (the site shows how many photos are waiting), and run **Test restore** now and then: it restores a few random photos to a temporary folder, checks their SHA-256, and has restic re-read 5% of the backup's data. Results show on the admin page.

To restore everything after losing the library drive: `restic -r E:\MemoriaBackup restore latest --target D:\` (it asks for the password).

## Copies of the database

Albums, comments, favorites, people and each photo's details live only in the site's database (Cloudflare D1). Once a week, after a sync, the agent copies it into `Photos/Memoria database`, and **Back up now** makes a fresh copy first if the newest is over a day old, so the WD drive has them too. A copy is kept only if it loads into an empty database with every row. Old copies are never removed. Admin → Backups shows when the last one was made.

A copy holds the family's email addresses and comments, so keep it private. Sign-in sessions and Google's tokens are left out: after a restore, everyone signs in again. The previews and thumbnails are in R2, not in the copy.

To make one now: `pnpm --filter @memoria/agent db:copy`.

### Restoring the database

For a mistake in the last 7 days (30 on the paid plan), Cloudflare's own Time Travel is quicker: `pnpm exec wrangler d1 time-travel restore memoria --timestamp=...` in `apps/web`. Otherwise, from a copy:

1. Check and unpack it: `pnpm --filter @memoria/agent db:copy --unpack "D:\Memoria\Photos\Memoria database\memoria-2026-12-20-0412.sql.gz"`. This writes the `.sql` beside it; delete that when you're done.
2. In `apps/web`, make an empty database: `pnpm exec wrangler d1 create memoria-restored`.
3. Load the copy: `pnpm exec wrangler d1 execute memoria-restored --remote --file "<the .sql file>"`.
4. Put the new database's name and id in `wrangler.jsonc` (the `DB` binding) and deploy. Don't apply migrations first: the copy has the tables and remembers which migrations it had.

Then look at Photos and Albums before deleting the old database.

## Importing a Google Photos or iCloud export

The site's **Admin → Import** brings in an existing library without sending the originals through the cloud:

1. Add `"importDir": "F:\\Memoria_Import"` to `config.json` (any folder on the PC), then restart the agent (Task Scheduler: **End**, then **Run**).
2. Unzip the export into that folder, keeping its folders as they are. Google Takeout: every `takeout-*.zip`. iCloud (privacy.apple.com): every `iCloud Photos Part N of M.zip`.
3. On this PC, open Admin → Import, choose the import folder, check the summary, and press Import. Keep the page open and in front until it's done: it hashes every file, reads its date (from the photo, then Google's `.json` files, then iCloud's `Photo Details.csv`), and makes the previews.
4. The agent copies each original from the import folder into `Photos/`, with the same SHA-256 checks as a sync, and the next backup includes them. It only reads the import folder. Once Admin → Import no longer shows photos left to copy, you can delete the export.

A photo whose file was moved, renamed or changed stays waiting and shows under the sync runs on the admin page.

## Moving the library to another drive

Paths stored on the server are relative to the library folder (`Photos/2026/...`), so only this PC needs to know.

1. In Task Scheduler, **End** the `Memoria Agent` task.
2. Move or copy the whole library folder (the one containing `Photos`) to the new drive.
3. Change `libraryDir` in `config.json` to the new folder, e.g. `"F:\\Memoria"`.
4. Test one run: `pnpm --filter @memoria/agent sync`, then **Run** the task again.
5. With the WD drive plugged in, double-click **Back up now**. restic sees a new path, so it reads every file once (slower than usual) but stores almost nothing new. Run **Test restore** only after this backup, because it looks for photos at their new path.

## Configuration

| `config.json` | Environment variable  | Default                              |
| ------------- | --------------------- | ------------------------------------ |
| `apiUrl`      | `MEMORIA_API_URL`     | `https://memoria.kyletranfaglia.top` |
| `libraryDir`  | `MEMORIA_LIBRARY_DIR` | required                             |
| `token`       | `MEMORIA_AGENT_TOKEN` | required                             |
| `backupRepo`  | `MEMORIA_BACKUP_REPO` | none (needed for backups)            |
| `importDir`   | `MEMORIA_IMPORT_DIR`  | none (needed for Admin → Import)     |

`MEMORIA_CONFIG` points to a config file somewhere else. To revoke a token, set `revoked_at` on its row in `agent_tokens`.
