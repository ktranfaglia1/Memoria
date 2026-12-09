# Memoria sync agent

Runs on the home Windows PC. Each run asks the API for photos waiting in the cloud inbox, downloads each one, checks its SHA-256, saves it to the library folder, reports it as saved, and exits. Task Scheduler starts a run when the PC starts up or wakes from sleep, and whenever you ask; nothing polls in the background. The PC only makes outgoing HTTPS requests; nothing on it is exposed to the internet.

## What it writes

```
<libraryDir>/
  Photos/2026/2026-11-27_<id>.heic        the original, byte for byte
  Photos/2026/2026-11-27_<id>.heic.json   sidecar: hash, original name, dates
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

## Setup on Windows

1. Install Node.js 26 and pnpm 12, clone the repo, and run `pnpm install`.
2. Create a token, then run the command it prints (from `apps/web`) to register its hash:
   ```
   pnpm --filter @memoria/agent token:new home-pc
   ```
3. Copy `config.example.json` to `config.json` (git-ignored) and fill in `libraryDir` and `token`.
4. Test one run: `pnpm --filter @memoria/agent sync`
5. Create the scheduled task (Task Scheduler → **Create Task**, not "Create Basic Task"):
   - **General:** name it `Memoria Agent`. Choose **Run whether user is logged on or not** and tick **Do not store password** (the agent only uses local files and outgoing HTTPS).
   - **Triggers:**
     - **At startup**, with **Delay task for: 1 minute**.
     - **On an event**: Log `System`, Source `Power-Troubleshooter`, Event ID `1`. Windows logs this event on every wake from sleep.
   - **Actions:** Start a program → `scripts\run-agent.cmd` in this folder (full path).
   - **Conditions:** untick **Start the task only if the computer is on AC power**.
   - **Settings:** keep **Allow task to be run on demand**; set **Stop the task if it runs longer than** to 4 hours (stopping early is safe; the next run finishes the job); **If the task is already running:** Do not start a new instance.
6. For a manual "Sync now", make a desktop shortcut whose target is:
   ```
   C:\Windows\System32\schtasks.exe /run /tn "Memoria Agent"
   ```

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

## Configuration

| `config.json` | Environment variable  | Default                              |
| ------------- | --------------------- | ------------------------------------ |
| `apiUrl`      | `MEMORIA_API_URL`     | `https://memoria.kyletranfaglia.top` |
| `libraryDir`  | `MEMORIA_LIBRARY_DIR` | required                             |
| `token`       | `MEMORIA_AGENT_TOKEN` | required                             |

`MEMORIA_CONFIG` points to a config file somewhere else. To revoke a token, set `revoked_at` on its row in `agent_tokens`.
