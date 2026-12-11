import { useEffect, useRef, useState } from "react";
import {
  ImportCheckResponse,
  ImportResponse,
  ImportStatus,
  MAX_IMPORT_BATCH,
  MAX_IMPORT_CHECK,
  isVideoType,
  type ImportFile,
  type PhotoType,
} from "@memoria/shared";
import { addDerivatives, readTakenAt } from "../lib/client/derivatives.ts";
import { flushReports, report } from "../lib/client/report.ts";
import {
  DEFAULT_IMPORT_OPTIONS,
  appleDates,
  planExport,
  takeoutTakenAt,
  type ExportPlan,
  type ImportOptions,
} from "../lib/client/takeout.ts";
import {
  HttpError,
  detectType,
  sha256OfFile,
  unsupportedReason,
  withRetry,
} from "../lib/client/upload.ts";

interface Person {
  id: string;
  name: string;
}

/** One photo to import: the first copy found of each distinct file. */
interface Entry {
  file: File;
  path: string;
  albums: string[];
  sha256: string;
  takenAt: number | null;
  contentType: PhotoType;
}

interface Scan {
  entries: Entry[];
  existing: Map<string, { id: string; needsPreview: boolean }>;
  possibleDuplicates: Set<string>;
  leftOut: ExportPlan["leftOut"] & { unsupported: number };
  albums: Map<string, number>;
  files: number;
}

type Phase =
  | { kind: "idle" }
  | { kind: "reading"; done: number; total: number }
  | { kind: "review"; scan: Scan }
  | {
      kind: "importing";
      recorded: number;
      toRecord: number;
      previews: number;
      previewsTotal: number;
      previewFailures: number;
    }
  | {
      kind: "done";
      imported: number;
      albumsCreated: number;
      previewFailures: number;
    }
  | { kind: "error"; message: string };

async function postJson<T>(
  url: string,
  body: unknown,
  parse: (data: unknown) => T,
): Promise<T> {
  return withRetry(async () => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      let message = response.statusText;
      try {
        message =
          ((await response.json()) as { error?: string }).error ?? message;
      } catch {
        // keep statusText
      }
      throw new HttpError(response.status, message);
    }
    return parse(await response.json());
  });
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong";

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

function size(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export default function Importer({
  people,
  meId,
}: {
  people: Person[];
  meId: string;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [options, setOptions] = useState<ImportOptions>(DEFAULT_IMPORT_OPTIONS);
  const [skipPossible, setSkipPossible] = useState(false);
  const [creditTo, setCreditTo] = useState(meId);
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const busy = phase.kind === "reading" || phase.kind === "importing";

  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
  }, []);

  // Reading and importing only run while the page is open: warn before
  // leaving, and keep the screen on.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock
      ?.request("screen")
      .then((sentinel) => (lock = sentinel))
      .catch(() => {});
    return () => {
      window.removeEventListener("beforeunload", warn);
      void lock?.release();
    };
  }, [busy]);

  // How many the home PC still has to copy.
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const response = await fetch("/api/admin/imports");
        if (response.ok && !stopped) {
          setStatus(ImportStatus.parse(await response.json()));
        }
      } catch {
        // Shown again on the next try.
      }
    };
    void load();
    const timer = setInterval(load, 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  async function read(files: File[]) {
    const byPath = new Map(files.map((f) => [f.webkitRelativePath, f]));
    if (byPath.has("")) {
      setPhase({
        kind: "error",
        message: "Choose a folder, not single files.",
      });
      return;
    }
    const plan = planExport([...byPath.keys()], options);
    setPhase({ kind: "reading", done: 0, total: plan.media.length });
    try {
      const csvDates = new Map<string, number>();
      for (const path of plan.detailFiles) {
        for (const [name, ms] of appleDates(await byPath.get(path)!.text())) {
          csvDates.set(name, ms);
        }
      }

      const bySha = new Map<string, Entry>();
      let unsupported = 0;
      let shown = 0;
      for (const [i, media] of plan.media.entries()) {
        if (Date.now() - shown > 200) {
          shown = Date.now();
          setPhase({ kind: "reading", done: i, total: plan.media.length });
        }
        const file = byPath.get(media.path)!;
        if (unsupportedReason(file)) {
          unsupported++;
          continue;
        }
        const sha256 = await sha256OfFile(file);
        const seen = bySha.get(sha256);
        if (seen) {
          // Takeout puts album photos in their year's folder too.
          if (media.album && !seen.albums.includes(media.album)) {
            seen.albums.push(media.album);
          }
          continue;
        }
        const contentType = detectType(file.name, file.type)!;
        let takenAt = await readTakenAt(file, contentType);
        const sidecar = plan.sidecars.get(media.path);
        if (takenAt === null && sidecar) {
          takenAt = takeoutTakenAt(await byPath.get(sidecar)!.text());
        }
        takenAt ??= csvDates.get(file.name.toLowerCase()) ?? null;
        bySha.set(sha256, {
          file,
          path: media.path,
          albums: media.album ? [media.album] : [],
          sha256,
          takenAt,
          contentType,
        });
      }

      const entries = [...bySha.values()];
      setPhase({
        kind: "reading",
        done: plan.media.length,
        total: plan.media.length,
      });
      const existing: Scan["existing"] = new Map();
      const possibleDuplicates = new Set<string>();
      for (let i = 0; i < entries.length; i += MAX_IMPORT_CHECK) {
        const result = await postJson(
          "/api/admin/imports/check",
          {
            files: entries.slice(i, i + MAX_IMPORT_CHECK).map((e) => ({
              sha256: e.sha256,
              takenAt: e.takenAt,
              video: isVideoType(e.contentType),
            })),
          },
          (data) => ImportCheckResponse.parse(data),
        );
        for (const e of result.existing) existing.set(e.sha256, e);
        for (const sha of result.possibleDuplicates)
          possibleDuplicates.add(sha);
      }

      const albums = new Map<string, number>();
      for (const entry of entries) {
        for (const album of entry.albums) {
          albums.set(album, (albums.get(album) ?? 0) + 1);
        }
      }
      setPhase({
        kind: "review",
        scan: {
          entries,
          existing,
          possibleDuplicates,
          leftOut: { ...plan.leftOut, unsupported },
          albums,
          files: files.length,
        },
      });
    } catch (error) {
      setPhase({ kind: "error", message: messageOf(error) });
    }
  }

  async function run(scan: Scan) {
    const isNew = (e: Entry) => !scan.existing.has(e.sha256);
    const skipped = (e: Entry) =>
      isNew(e) && skipPossible && scan.possibleDuplicates.has(e.sha256);
    // New photos, plus ones Memoria has that belong in an album.
    const toRecord = scan.entries.filter(
      (e) => !skipped(e) && (isNew(e) || e.albums.length > 0),
    );
    // An import that stopped partway: Memoria has these, but not their previews.
    const previewQueue: { photoId: string; entry: Entry }[] = scan.entries
      .filter((e) => scan.existing.get(e.sha256)?.needsPreview)
      .map((e) => ({ photoId: scan.existing.get(e.sha256)!.id, entry: e }));

    let recorded = 0;
    let previews = 0;
    let previewFailures = 0;
    let imported = 0;
    let albumsCreated = 0;
    const show = () =>
      setPhase({
        kind: "importing",
        recorded,
        toRecord: toRecord.length,
        previews,
        previewsTotal: previewQueue.length,
        previewFailures,
      });
    show();

    // Previews are made one at a time while batches keep being recorded.
    let previewsDone = false;
    const signal: { wake: (() => void) | null } = { wake: null };
    const previewWorker = (async () => {
      for (;;) {
        const next = previewQueue[previews + previewFailures];
        if (!next) {
          if (previewsDone) return;
          await new Promise<void>((resolve) => (signal.wake = resolve));
          continue;
        }
        try {
          await addDerivatives(
            next.photoId,
            next.entry.file,
            next.entry.contentType,
          );
          previews++;
        } catch (error) {
          previewFailures++;
          report({
            kind: "preview_failed",
            photoId: next.photoId,
            message: messageOf(error),
            fileSize: next.entry.file.size,
            contentType: next.entry.contentType,
          });
        }
        show();
      }
    })();
    const queuePreview = (photoId: string, entry: Entry) => {
      previewQueue.push({ photoId, entry });
      signal.wake?.();
    };

    try {
      for (let i = 0; i < toRecord.length; i += MAX_IMPORT_BATCH) {
        const batch = toRecord.slice(i, i + MAX_IMPORT_BATCH);
        const byClientId = new Map(batch.map((e) => [e.sha256, e]));
        const files: ImportFile[] = batch.map((e) => ({
          clientId: e.sha256,
          sha256: e.sha256,
          size: e.file.size,
          contentType: e.contentType,
          name: e.file.name.slice(0, 255),
          takenAt: e.takenAt,
          importPath: e.path,
          albums: e.albums.slice(0, 10),
        }));
        const result = await postJson(
          "/api/admin/imports",
          { files, creditTo },
          (data) => ImportResponse.parse(data),
        );
        albumsCreated += result.albumsCreated;
        for (const slot of result.slots) {
          if (slot.action === "import") {
            imported++;
            queuePreview(slot.photoId, byClientId.get(slot.clientId)!);
          }
        }
        recorded += batch.length;
        show();
      }
    } catch (error) {
      previewsDone = true;
      signal.wake?.();
      await previewWorker;
      setPhase({
        kind: "error",
        message: `Stopped after ${plural(recorded, "photo")}: ${messageOf(error)}. Choose the folder again to carry on; what's done is skipped.`,
      });
      return;
    }
    previewsDone = true;
    signal.wake?.();
    await previewWorker;
    void flushReports();
    setPhase({ kind: "done", imported, albumsCreated, previewFailures });
  }

  const optionBox = (key: keyof ImportOptions, label: string, hint: string) => (
    <label className="flex gap-3 py-2" aria-label={label}>
      <input
        type="checkbox"
        className="mt-1"
        checked={options[key]}
        disabled={phase.kind !== "idle" && phase.kind !== "error"}
        onChange={(e) =>
          setOptions({ ...options, [key]: e.currentTarget.checked })
        }
      />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-fg-muted">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="mt-6 text-sm">
      {status && status.waiting > 0 && (
        <p
          role="status"
          className="mb-5 rounded-lg border border-line bg-surface p-3"
        >
          The home PC has {plural(status.waiting, "photo")} (
          {size(status.waitingBytes)}) left to copy from the import folder. It
          works through them while it's on; the admin page lists any it couldn't
          find.
        </p>
      )}

      <ol className="list-decimal space-y-2 pl-5">
        <li>
          On the home PC, unzip the Google Takeout or iCloud export into the
          import folder: <code>importDir</code> in the agent's{" "}
          <code>config.json</code> (for example <code>F:\Memoria_Import</code>).
          Keep the zips' folders as they are.
        </li>
        <li>
          On the same PC, choose that import folder below (or a folder inside
          it). Memoria reads every file to check it, which can take a while for
          a big export.
        </li>
        <li>
          Review what was found, then import. Keep this page open and in front
          until it's done; the home PC then copies the originals into the
          library on its own.
        </li>
      </ol>

      <fieldset className="mt-6 rounded-xl border border-line bg-surface px-4 py-2">
        <legend className="px-1 font-medium">Options</legend>
        {optionBox(
          "skipEdited",
          "Skip Google's edited copies",
          'Leaves out "-edited" files when their original is there too.',
        )}
        {optionBox(
          "skipLivePhotoVideos",
          "Skip the video half of Live Photos",
          "A short video next to a photo with the same name; otherwise each becomes a 2-second video.",
        )}
        {optionBox(
          "makeAlbums",
          "Make albums from album folders",
          'Takeout\'s album folders become albums (not "Photos from 2019" and the like).',
        )}
        {people.length > 1 && (
          <label className="flex items-center gap-3 py-2">
            <span className="font-medium">Credit the photos to</span>
            <select
              value={creditTo}
              disabled={busy}
              onChange={(e) => setCreditTo(e.currentTarget.value)}
              className="rounded-md border border-line bg-canvas px-2 py-1"
            >
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.id === meId ? " (you)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </fieldset>

      <input
        ref={folderRef}
        type="file"
        multiple
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = "";
          if (files.length > 0) void read(files);
        }}
      />
      {(phase.kind === "idle" ||
        phase.kind === "error" ||
        phase.kind === "done") && (
        <button
          type="button"
          onClick={() => folderRef.current?.click()}
          className="mt-6 w-full rounded-xl bg-accent px-5 py-4 text-lg font-semibold text-on-accent"
        >
          Choose the import folder
        </button>
      )}

      {phase.kind === "error" && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-line bg-surface p-3"
        >
          {phase.message}
        </p>
      )}

      {phase.kind === "reading" && (
        <Progress
          label={
            phase.done < phase.total
              ? `Reading ${phase.done.toLocaleString()} of ${plural(phase.total, "file")}…`
              : "Checking what Memoria already has…"
          }
          value={phase.total ? phase.done / phase.total : 1}
        />
      )}

      {phase.kind === "review" && (
        <Review
          scan={phase.scan}
          skipPossible={skipPossible}
          setSkipPossible={setSkipPossible}
          onImport={() => void run(phase.scan)}
          onCancel={() => setPhase({ kind: "idle" })}
        />
      )}

      {phase.kind === "importing" && (
        <>
          <Progress
            label={`Recorded ${phase.recorded.toLocaleString()} of ${plural(phase.toRecord, "photo")}`}
            value={phase.toRecord ? phase.recorded / phase.toRecord : 1}
          />
          <Progress
            label={`Previews made: ${phase.previews.toLocaleString()} of ${phase.previewsTotal.toLocaleString()}${
              phase.previewFailures
                ? ` (${phase.previewFailures} couldn't be made)`
                : ""
            }`}
            value={
              phase.previewsTotal
                ? (phase.previews + phase.previewFailures) / phase.previewsTotal
                : 0
            }
          />
          <p className="mt-3 text-fg-muted">
            Keep this page open and in front: previews pause while it's in the
            background.
          </p>
        </>
      )}

      {phase.kind === "done" && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-line bg-surface p-3"
        >
          {phase.imported === 0
            ? "Nothing new to import: Memoria already has everything in this folder, and its albums and previews are up to date."
            : `Imported ${plural(phase.imported, "photo")}${
                phase.albumsCreated > 0
                  ? ` and made ${plural(phase.albumsCreated, "album")}`
                  : ""
              }. They're in Photos now; the home PC copies the originals into the library while it's on.`}
          {phase.previewFailures > 0 &&
            ` ${plural(phase.previewFailures, "preview")} couldn't be made in this browser; Admin → Make missing previews can make them once the PC has copied the originals.`}
        </p>
      )}
    </div>
  );
}

function Progress({ label, value }: { label: string; value: number }) {
  return (
    <div className="mt-5">
      <p aria-live="polite">{label}</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded bg-line">
        <div
          className="h-full bg-accent transition-[width]"
          style={{ width: `${Math.round(value * 100)}%` }}
        />
      </div>
    </div>
  );
}

function Review({
  scan,
  skipPossible,
  setSkipPossible,
  onImport,
  onCancel,
}: {
  scan: Scan;
  skipPossible: boolean;
  setSkipPossible: (skip: boolean) => void;
  onImport: () => void;
  onCancel: () => void;
}) {
  const fresh = scan.entries.filter((e) => !scan.existing.has(e.sha256));
  const possible = fresh.filter((e) => scan.possibleDuplicates.has(e.sha256));
  const importing = skipPossible
    ? fresh.length - possible.length
    : fresh.length;
  const bytes = fresh
    .filter((e) => !(skipPossible && scan.possibleDuplicates.has(e.sha256)))
    .reduce((sum, e) => sum + e.file.size, 0);
  const unfinished = [...scan.existing.values()].filter(
    (e) => e.needsPreview,
  ).length;
  const { leftOut } = scan;
  const leftOutParts = [
    leftOut.edited && plural(leftOut.edited, "edited copy", "edited copies"),
    leftOut.livePhotoVideos &&
      plural(leftOut.livePhotoVideos, "Live Photo video"),
    leftOut.trash && `${plural(leftOut.trash, "file")} in Google's trash`,
    leftOut.unsupported &&
      `${plural(leftOut.unsupported, "file")} too large or empty`,
    leftOut.other && plural(leftOut.other, "other file"),
  ].filter(Boolean);

  return (
    <div className="mt-6 rounded-xl border border-line bg-surface p-4">
      <h2 className="font-serif text-xl font-medium">What's in the folder</h2>
      <ul className="mt-3 space-y-1">
        <li>
          <strong>{plural(importing, "new photo")}</strong> to import (
          {size(bytes)})
        </li>
        <li>
          {plural(scan.existing.size, "photo")} already in Memoria
          {unfinished > 0 &&
            ` (${unfinished} still need previews; they'll be made too)`}
        </li>
        {leftOutParts.length > 0 && (
          <li>Left out: {leftOutParts.join(", ")}</li>
        )}
        {scan.albums.size > 0 && (
          <li>
            Albums: {[...scan.albums.keys()].slice(0, 12).join(", ")}
            {scan.albums.size > 12 && `, and ${scan.albums.size - 12} more`}
          </li>
        )}
      </ul>

      {possible.length > 0 && (
        <label
          className="mt-4 flex gap-3 rounded-lg border border-line p-3"
          aria-label="Skip possible duplicates"
        >
          <input
            type="checkbox"
            className="mt-1"
            checked={skipPossible}
            onChange={(e) => setSkipPossible(e.currentTarget.checked)}
          />
          <span>
            <span className="font-medium">
              Skip {plural(possible.length, "possible duplicate")}
            </span>
            <span className="block text-fg-muted">
              Not the same file, but Memoria has a photo taken in the same
              second. Google's "Storage saver" copies look like this. Left
              unticked, they're imported too.
            </span>
          </span>
        </label>
      )}

      <div className="mt-5 flex gap-3">
        <button
          type="button"
          disabled={
            importing === 0 && unfinished === 0 && scan.albums.size === 0
          }
          onClick={onImport}
          className="rounded-xl bg-accent px-5 py-3 font-semibold text-on-accent disabled:opacity-60"
        >
          {importing > 0 ? `Import ${plural(importing, "photo")}` : "Finish"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-line px-5 py-3 font-medium"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
