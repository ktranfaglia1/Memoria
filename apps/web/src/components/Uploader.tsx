import { useCallback, useEffect, useRef, useState } from "react";
import { needsParts, type UploadFile } from "@memoria/shared";
import { addDerivatives, readTakenAt } from "../lib/client/derivatives.ts";
import { flushReports, report } from "../lib/client/report.ts";
import {
  InterruptedError,
  StalledError,
  UPLOAD_ATTEMPTS,
  UPLOAD_RETRY_BASE_MS,
  detectType,
  putInParts,
  putPhoto,
  requestSlots,
  runPool,
  sha256OfFile,
  unsupportedReason,
  waitUntilOnline,
  withRetry,
} from "../lib/client/upload.ts";

type Status =
  | "checking"
  | "waiting"
  | "uploading"
  | "finishing"
  | "offline"
  | "done"
  | "duplicate"
  | "inbox_full"
  | "skipped"
  | "failed";

interface Item {
  id: string;
  file: File;
  status: Status;
  progress: number;
  note?: string;
}

const STATUS_LABEL: Record<Status, string> = {
  checking: "Checking…",
  waiting: "Waiting",
  uploading: "Uploading",
  finishing: "Making preview…",
  offline: "Waiting for connection",
  done: "Uploaded",
  duplicate: "Already in library",
  inbox_full: "Inbox full",
  skipped: "Skipped",
  failed: "Not uploaded",
};

const PARALLEL_UPLOADS = 3;

export default function Uploader() {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  // Aborted to restart in-flight uploads when the page returns from the background.
  const interruptRef = useRef(new AbortController());
  // Failed photos are retried automatically once when the connection comes back.
  const autoRetriedRef = useRef(false);

  const update = useCallback((id: string, patch: Partial<Item>) => {
    setItems((all) =>
      all.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }, []);

  // Uploads only run while the page is open (iOS has no background uploads),
  // so warn before leaving and keep the screen on.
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

  // Send reports left over from an earlier visit.
  useEffect(() => {
    void flushReports();
  }, []);

  // iOS freezes uploads while Safari is in the background or the screen is
  // locked, and the frozen connections rarely recover. Restart them on return.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else if (busyRef.current && Date.now() - hiddenAt > 3000) {
        interruptRef.current.abort();
        interruptRef.current = new AbortController();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      void flushReports();
      if (busyRef.current || autoRetriedRef.current) return;
      if (itemsRef.current.some((item) => item.status === "failed")) {
        autoRetriedRef.current = true;
        retryFailed();
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  });

  async function uploadOne(item: Item, photoId: string) {
    const { file } = item;
    const details = {
      fileSize: file.size,
      contentType: file.type || undefined,
    };
    let bytesSent = 0;
    let lastError: unknown = null;
    update(item.id, { status: "uploading", progress: 0, note: undefined });
    try {
      const onProgress = (progress: number) => {
        bytesSent = Math.round(progress * file.size);
        update(item.id, { progress });
      };
      const waitForConnection = async () => {
        if (!navigator.onLine) {
          update(item.id, { status: "offline" });
          await waitUntilOnline();
          update(item.id, { status: "uploading" });
        }
      };
      const onRetry = (error: unknown, attempt: number) => {
        lastError = error;
        if (error instanceof StalledError) {
          report({
            kind: "upload_stalled",
            photoId,
            message: error.message,
            attempt,
            bytesSent: error.bytesSent,
            ...details,
          });
        }
        update(item.id, { note: "Connection trouble, retrying…" });
      };
      if (needsParts(file.size)) {
        // Large videos: in parts, so a dropped connection only costs one part.
        await putInParts(photoId, file, onProgress, {
          signal: () => interruptRef.current.signal,
          beforePart: waitForConnection,
          onRetry,
        });
      } else {
        await withRetry(
          async () => {
            await waitForConnection();
            return putPhoto(
              photoId,
              file,
              onProgress,
              interruptRef.current.signal,
            );
          },
          {
            attempts: UPLOAD_ATTEMPTS,
            baseDelayMs: UPLOAD_RETRY_BASE_MS,
            isFree: (error) => error instanceof InterruptedError,
            onRetry: (error, attempt) => {
              onRetry(error, attempt);
              update(item.id, { progress: 0 });
            },
          },
        );
      }
      if (lastError) {
        report({
          kind: "upload_recovered",
          photoId,
          message: messageOf(lastError),
          ...details,
        });
      }
      // The photo is safe now; the gallery thumbnail and preview come next.
      // If they fail, the photo still counts as uploaded, and the admin page
      // can make them later from the cloud original.
      update(item.id, { status: "finishing", progress: 1, note: undefined });
      try {
        await addDerivatives(
          photoId,
          file,
          detectType(file.name, file.type) ?? file.type,
        );
      } catch (error) {
        report({
          kind: "preview_failed",
          photoId,
          message: messageOf(error),
          ...details,
        });
      }
      update(item.id, { status: "done", progress: 1 });
    } catch (error) {
      update(item.id, { status: "failed", note: messageOf(error) });
      report({
        kind: "upload_failed",
        photoId,
        message: messageOf(error),
        attempt: UPLOAD_ATTEMPTS,
        bytesSent: error instanceof StalledError ? error.bytesSent : bytesSent,
        ...details,
      });
    }
  }

  async function start(files: File[]) {
    setNotice(null);
    setBusy(true);
    const batch: Item[] = files.map((file) => ({
      id: crypto.randomUUID(),
      file,
      status: "checking",
      progress: 0,
    }));
    setItems((all) => [...batch, ...all]);

    try {
      // Hash one file at a time to keep memory low on phones.
      const requests: UploadFile[] = [];
      for (const item of batch) {
        const reason = unsupportedReason(item.file);
        if (reason) {
          update(item.id, { status: "skipped", note: reason });
          continue;
        }
        requests.push({
          clientId: item.id,
          sha256: await sha256OfFile(item.file),
          size: item.file.size,
          contentType: detectType(item.file.name, item.file.type)!,
          name: item.file.name.slice(0, 255),
          takenAt: await readTakenAt(
            item.file,
            detectType(item.file.name, item.file.type)!,
          ),
        });
      }
      if (requests.length === 0) return;

      const slots = await requestSlots(requests);
      const toUpload: { item: Item; photoId: string }[] = [];
      for (const slot of slots) {
        const item = batch.find((b) => b.id === slot.clientId)!;
        if (slot.action === "upload") {
          update(item.id, { status: "waiting" });
          toUpload.push({ item, photoId: slot.photoId });
        } else {
          update(item.id, {
            status: slot.action,
            progress: slot.action === "duplicate" ? 1 : 0,
          });
        }
      }
      if (slots.some((s) => s.action === "inbox_full")) {
        setNotice(
          "The cloud inbox is full. The rest will upload after the home PC syncs; try again later.",
        );
      }

      await runPool(toUpload, PARALLEL_UPLOADS, ({ item, photoId }) =>
        uploadOne(item, photoId),
      );
    } catch (error) {
      report({
        kind: "slots_failed",
        photoId: null,
        message: messageOf(error),
      });
      setNotice(
        `Couldn't start the upload: ${messageOf(error)}. Check your connection and tap Retry.`,
      );
      setItems((all) =>
        all.map((item) =>
          item.status === "checking" || item.status === "waiting"
            ? { ...item, status: "failed" }
            : item,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  function retryFailed() {
    const failed = itemsRef.current.filter(
      (item) => item.status === "failed" || item.status === "inbox_full",
    );
    setItems((all) => all.filter((item) => !failed.includes(item)));
    void start(failed.map((item) => item.file));
  }

  const count = (...statuses: Status[]) =>
    items.filter((i) => statuses.includes(i.status)).length;
  const finished = count(
    "done",
    "duplicate",
    "skipped",
    "failed",
    "inbox_full",
  );
  const failedCount = count("failed", "inbox_full");
  const notUploaded = count("failed");

  return (
    <section aria-labelledby="upload-heading" className="mt-8">
      <h2 id="upload-heading" className="sr-only">
        Upload photos
      </h2>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/*,video/*,.heic,.heif,.dng,.mov,.mp4,.m4v"
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = "";
          if (files.length === 0) return;
          autoRetriedRef.current = false;
          void start(files);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="w-full rounded-xl bg-accent px-5 py-4 text-lg font-semibold text-on-accent disabled:opacity-60"
      >
        {busy ? "Uploading… keep this screen open" : "Choose photos"}
      </button>

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-line bg-surface p-3 text-sm"
        >
          {notice}
        </p>
      )}

      {!busy && notUploaded > 0 && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-line bg-surface p-3 text-sm"
        >
          {notUploaded === 1
            ? "1 photo wasn't"
            : `${notUploaded} photos weren't`}{" "}
          uploaded, probably because of a weak connection. Tap Retry, or select
          the same photos again later: anything already in your library is
          skipped.
        </p>
      )}

      {items.length > 0 && (
        <div className="mt-6">
          <div className="flex items-baseline justify-between text-sm">
            <p aria-live="polite">
              {finished} of {items.length} done · {count("done")} uploaded ·{" "}
              {count("duplicate")} already saved
            </p>
            {!busy && failedCount > 0 && (
              <button
                type="button"
                onClick={retryFailed}
                className="font-medium text-accent"
              >
                Retry {failedCount}
              </button>
            )}
          </div>
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
            {items.map((item) => (
              <li key={item.id} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  {item.status === "failed" && <Thumbnail file={item.file} />}
                  <span className="min-w-0 flex-1 truncate">
                    {item.file.name}
                  </span>
                  <span className="shrink-0 text-fg-muted">
                    {item.status === "uploading"
                      ? `${Math.round(item.progress * 100)}%`
                      : STATUS_LABEL[item.status]}
                  </span>
                </div>
                {item.note && (
                  <p className="mt-1 text-xs text-fg-muted">{item.note}</p>
                )}
                {item.status === "uploading" && (
                  <div className="mt-2 h-1 overflow-hidden rounded bg-line">
                    <div
                      className="h-full bg-accent transition-[width]"
                      style={{ width: `${item.progress * 100}%` }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Upload failed";
}

/** A small preview, so a photo that failed can be recognized without its file name. */
function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      className="size-12 shrink-0 rounded-md object-cover"
      onError={() => setUrl(null)}
    />
  );
}
