import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  MAX_FILES_PER_BATCH,
  isVideoType,
  needsParts,
  type UploadFile,
} from "@memoria/shared";
import {
  addDerivatives,
  makeDerivatives,
  makeVideoDerivatives,
  readTakenAt,
} from "../lib/client/derivatives.ts";
import { isIos } from "../lib/client/ios.ts";
import { refreshPcStatus } from "../lib/client/pc-status.ts";
import { droppedFiles, sortPicked, type Picked } from "../lib/client/pick.ts";
import { flushReports, report } from "../lib/client/report.ts";
import {
  InterruptedError,
  StalledError,
  UPLOAD_ATTEMPTS,
  UPLOAD_RETRY_BASE_MS,
  detectType,
  UPLOADED_EVENT,
  makeLimiter,
  putInParts,
  putPhoto,
  requestSlots,
  sha256OfFile,
  unsupportedReason,
  waitUntilOnline,
  withRetry,
} from "../lib/client/upload.ts";
import { countItems } from "../lib/counts.ts";
import Alert from "./Alert.tsx";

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
  /** Which pick of files it came in, counting from 1. */
  batch: number;
  file: File;
  status: Status;
  progress: number;
  note?: string;
  /** Once made: shows videos and HEIC photos the browser can't draw itself. */
  thumb?: Blob;
}

const STATUS_LABEL: Record<Status, string> = {
  checking: "Checking…",
  waiting: "Waiting",
  uploading: "Uploading",
  finishing: "Making preview…",
  offline: "Waiting for connection",
  done: "Uploaded",
  duplicate: "Already in library",
  inbox_full: "Waits for backup",
  skipped: "Skipped",
  failed: "Not uploaded",
};

const PARALLEL_UPLOADS = 3;

/** Bigger batches (folders) list only what's in progress or needs attention. */
const LIST_ALL_UP_TO = 30;
const ALWAYS_LISTED = new Set<Status>([
  "uploading",
  "finishing",
  "offline",
  "failed",
]);

/** The demo's stop: what the guest picked, drawn here and sent nowhere. */
interface GuestStop {
  count: number;
  /** "1 video", "3 photos". */
  what: string;
  /** Object URLs of a few thumbnails made on this device. */
  thumbs: string[];
}

/** How many of a guest's photos get a thumbnail in the demo's note. */
const GUEST_THUMBS = 3;

export default function Uploader({ demo = false }: { demo?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [guestStop, setGuestStop] = useState<GuestStop | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [ignoredNote, setIgnoredNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // Known only in the browser, so set once the page has loaded.
  const [ios, setIos] = useState(false);
  useEffect(() => setIos(isIos()), []);
  const inputRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  // Uploads from every chunk of a batch share these slots.
  const limitRef = useRef(makeLimiter(PARALLEL_UPLOADS));
  const dragDepthRef = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const batchCount = useRef(0);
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

  // React has no prop for folder picking.
  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
  }, []);

  // Photos and folders can be dropped anywhere on the page (on a computer).
  // Every file drag is caught, so a drop never opens the photo in the tab.
  useEffect(() => {
    const hasFiles = (event: DragEvent) =>
      event.dataTransfer?.types.includes("Files") ?? false;
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepthRef.current++;
      setDragging(true);
    };
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = busyRef.current ? "none" : "copy";
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);
      if (busyRef.current) return;
      // Taken now: the browser empties the drop's list once this returns.
      const picked = droppedFiles(event.dataTransfer!);
      autoRetriedRef.current = false;
      void picked.then(start, (error: unknown) =>
        setNotice(`Couldn't read what was dropped: ${messageOf(error)}`),
      );
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  });

  // Send reports left over from an earlier visit.
  useEffect(() => {
    if (!demo) void flushReports();
  }, [demo]);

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

  /** Sends a photo's bytes; true once it is safe in the cloud. */
  async function uploadOne(item: Item, photoId: string): Promise<boolean> {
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
      update(item.id, { status: "finishing", progress: 1, note: undefined });
      return true;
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
      return false;
    }
  }

  /**
   * The photo is safe; now its gallery thumbnail and preview. Made outside
   * the upload slots, so uploads keep going while this waits (browsers hold
   * image decoding while the tab is in the background). If they fail, the
   * photo still counts as uploaded, and the admin page can make them later.
   */
  async function finishOne(item: Item, photoId: string) {
    const { file } = item;
    const type = detectType(file.name, file.type) ?? file.type;
    let thumb: Blob | undefined;
    let note: string | undefined;
    try {
      thumb = await addDerivatives(photoId, file, type);
    } catch (error) {
      note = `The ${isVideoType(type) ? "video" : "photo"} is safe, but its preview picture couldn't be made here. An admin can make it from the Admin page.`;
      report({
        kind: "preview_failed",
        photoId,
        message: messageOf(error),
        fileSize: file.size,
        contentType: file.type || undefined,
      });
    }
    update(item.id, { status: "done", progress: 1, thumb, note });
  }

  /** Hashes and dates a chunk of files, one at a time to keep memory low on phones. */
  async function checkFiles(chunk: Item[]): Promise<UploadFile[]> {
    const requests: UploadFile[] = [];
    for (const item of chunk) {
      const reason = unsupportedReason(item.file);
      if (reason) {
        update(item.id, { status: "skipped", note: reason });
        continue;
      }
      const contentType = detectType(item.file.name, item.file.type)!;
      requests.push({
        clientId: item.id,
        sha256: await sha256OfFile(item.file),
        size: item.file.size,
        contentType,
        name: item.file.name.slice(0, 255),
        takenAt: await readTakenAt(item.file, contentType),
      });
    }
    return requests;
  }

  /**
   * The demo: the first steps run on this device (reading the files, making
   * thumbnails), then it stops. Nothing is sent: no request is made at all,
   * and the demo's server has no upload routes either.
   */
  async function stopForGuest(files: File[]) {
    setBusy(true);
    const thumbs: string[] = [];
    for (const file of files.slice(0, GUEST_THUMBS)) {
      try {
        const type = detectType(file.name, file.type) ?? file.type;
        const made = isVideoType(type)
          ? await makeVideoDerivatives(file)
          : await makeDerivatives(file, type);
        thumbs.push(URL.createObjectURL(made.thumb));
      } catch {
        // A file this browser can't draw: the note still shows.
      }
    }
    setGuestStop((old) => {
      for (const url of old?.thumbs ?? []) URL.revokeObjectURL(url);
      return { count: files.length, what: countFiles(files), thumbs };
    });
    setBusy(false);
  }

  async function start(picked: Picked) {
    const { files, ignored } = sortPicked(picked);
    if (demo) {
      if (files.length > 0) await stopForGuest(files);
      return;
    }
    setNotice(null);
    setIgnoredNote(
      ignored === 0
        ? null
        : ignored === 1
          ? "Left out 1 file that isn't a photo or video."
          : `Left out ${ignored} files that aren't photos or videos (like .json and .aae files).`,
    );
    if (files.length === 0) return;
    setBusy(true);
    const batchNumber = ++batchCount.current;
    const batch: Item[] = files.map((file) => ({
      id: crypto.randomUUID(),
      batch: batchNumber,
      file,
      status: "checking",
      progress: 0,
    }));
    setItems((all) => [...batch, ...all]);

    // A chunk at a time, so a big folder starts uploading after its first
    // few hundred files are checked instead of after all of them.
    const uploads: Promise<void>[] = [];
    try {
      for (let i = 0; i < batch.length; i += MAX_FILES_PER_BATCH) {
        const chunk = batch.slice(i, i + MAX_FILES_PER_BATCH);
        const requests = await checkFiles(chunk);
        if (requests.length === 0) continue;

        const slots = await requestSlots(requests);
        for (const slot of slots) {
          const item = chunk.find((b) => b.id === slot.clientId)!;
          if (slot.action === "upload") {
            update(item.id, { status: "waiting" });
            uploads.push(
              limitRef
                .current(() => uploadOne(item, slot.photoId))
                .then((sent) =>
                  sent ? finishOne(item, slot.photoId) : undefined,
                ),
            );
          } else {
            update(item.id, {
              status: slot.action,
              progress: slot.action === "duplicate" ? 1 : 0,
            });
          }
        }

        if (slots.some((s) => s.action === "inbox_full")) {
          // The rest would be refused too; they wait for the next backup.
          const rest = new Set(
            batch.slice(i + MAX_FILES_PER_BATCH).map((item) => item.id),
          );
          setItems((all) =>
            all.map((item) =>
              rest.has(item.id) ? { ...item, status: "inbox_full" } : item,
            ),
          );
          setNotice(
            "The cloud inbox is full until the next backup on the home PC. After that, tap Retry to send the photos marked \u201cWaits for backup\u201d.",
          );
          break;
        }
      }
    } catch (error) {
      report({
        kind: "slots_failed",
        photoId: null,
        message: messageOf(error),
      });
      setNotice(
        `Couldn't start the upload: ${messageOf(error)}. Check your connection and tap Retry.`,
      );
      // Files not yet given a slot; those already queued carry on.
      const ids = new Set(batch.map((item) => item.id));
      setItems((all) =>
        all.map((item) =>
          ids.has(item.id) && item.status === "checking"
            ? { ...item, status: "failed" }
            : item,
        ),
      );
    } finally {
      await Promise.all(uploads);
      setBusy(false);
      window.dispatchEvent(new Event(UPLOADED_EVENT));
      if (!demo) refreshPcStatus(); // The header's count of photos waiting.
    }
  }

  function retryFailed() {
    const failed = itemsRef.current.filter(
      (item) => item.status === "failed" || item.status === "inbox_full",
    );
    setItems((all) => all.filter((item) => !failed.includes(item)));
    void start({ files: failed.map((item) => item.file), fromFolder: false });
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
  const notUploaded = items
    .filter((item) => item.status === "failed")
    .map((item) => item.file);
  const listed =
    items.length <= LIST_ALL_UP_TO
      ? items
      : items.filter(
          (item) =>
            ALWAYS_LISTED.has(item.status) ||
            (item.status === "done" && item.note),
        );
  const inProgress = count("checking", "waiting");
  // The latest pick of files (listed first), for the "All done" pile.
  const uploaded = items.filter(
    (item) => item.status === "done" && item.batch === items[0]?.batch,
  );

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
          void start({ files, fromFolder: false });
        }}
      />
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
          if (files.length === 0) return;
          autoRetriedRef.current = false;
          void start({ files, fromFolder: true });
        }}
      />
      {/* Phones: one big button. */}
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="w-full rounded-xl bg-accent px-5 py-4 text-lg font-semibold text-on-accent disabled:opacity-60 pointer-fine:hidden"
      >
        {busy ? "Uploading… keep this screen open" : "Choose photos"}
      </button>
      {/* Safari hands files over only once the iPhone has converted them (or
          fetched them from iCloud), and tells the page nothing until then. */}
      {ios && !busy && !demo && (
        <p className="mt-3 text-sm text-fg-muted">
          Videos can take a minute to get ready.
        </p>
      )}
      {/* Computers: a place to drop photos and folders (anywhere on the page
          works too), with buttons for picking them instead. */}
      <div className="hidden flex-col items-center rounded-2xl border-2 border-dashed border-line bg-surface/60 px-6 py-12 text-center pointer-fine:flex">
        <svg
          viewBox="0 0 24 24"
          className="size-10 text-accent"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9" />
          <path d="M4.5 14.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
        </svg>
        <p className="mt-3 font-serif text-xl font-medium">
          {busy
            ? "Uploading… keep this page open"
            : "Drag photos and folders here"}
        </p>
        <p className="mt-1 text-sm text-fg-muted">
          or pick them from this computer
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-60"
          >
            Choose photos
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => folderRef.current?.click()}
            className="rounded-lg border border-line bg-surface px-4 py-2 font-medium disabled:opacity-60"
          >
            Choose a folder
          </button>
        </div>
      </div>

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-canvas/85 p-6 backdrop-blur-sm">
          <p className="rounded-2xl border-2 border-dashed border-accent px-10 py-12 text-center font-serif text-2xl">
            {busy ? "Wait for these uploads to finish" : "Drop to add them"}
          </p>
        </div>
      )}

      {ignoredNote && (
        <p className="mt-4 text-sm text-fg-muted">{ignoredNote}</p>
      )}

      {notice && (
        <Alert tone="warning" className="mt-4">
          {notice}
        </Alert>
      )}

      {guestStop && (
        <div
          role="status"
          className="mt-6 rounded-2xl border border-line bg-surface p-5 shadow-sm"
        >
          {guestStop.thumbs.length > 0 && (
            <div className="mb-4 flex items-center">
              {guestStop.thumbs.map((url, i) => (
                <img
                  key={url}
                  src={url}
                  alt=""
                  className="size-16 print object-cover not-first:-ml-4"
                  style={{ rotate: `${(i - 1) * 6}deg` }}
                />
              ))}
              {guestStop.count > guestStop.thumbs.length && (
                <span className="ml-3 text-sm text-fg-muted">
                  +{guestStop.count - guestStop.thumbs.length} more
                </span>
              )}
            </div>
          )}
          <p className="font-serif text-xl font-medium">
            Stranger danger! <span aria-hidden="true">🙅</span>
          </p>
          <p className="mt-2 text-sm text-fg-muted">
            In the real Memoria,{" "}
            {guestStop.count === 1
              ? `this ${guestStop.what.slice(2)} would be on its way`
              : `these ${guestStop.what} would be on their way`}{" "}
            to the family library. But you're a guest, and we don't accept
            photos from strangers. {guestStop.count === 1 ? "It" : "They"} never
            left your device.
          </p>
          <p className="mt-2 text-sm font-medium">Carry on, demo user!</p>
        </div>
      )}

      {!busy && notUploaded.length > 0 && (
        <Alert tone="warning" className="mt-4">
          {countFiles(notUploaded)}{" "}
          {notUploaded.length === 1 ? "wasn't" : "weren't"} uploaded, probably
          because of a weak connection. Tap Retry, or choose the same files
          again later: anything already in the library is skipped.
        </Alert>
      )}

      {!busy && uploaded.length > 0 && finished === items.length && (
        <DoneStack
          key={uploaded[0]!.id}
          files={uploaded.slice(0, 5).map((item) => item.thumb ?? item.file)}
          added={countFiles(uploaded.map((item) => item.file))}
        />
      )}

      {items.length > 0 && (
        <div className="mt-6">
          <div className="flex items-baseline justify-between text-sm">
            <p aria-live="polite">
              {finished} of {items.length} done · {count("done")} uploaded ·{" "}
              {count("duplicate")} already in library
              {count("skipped") > 0 && ` · ${count("skipped")} skipped`}
              {count("inbox_full") > 0 &&
                ` · ${count("inbox_full")} wait for backup`}
              {listed.length < items.length &&
                inProgress > 0 &&
                ` · ${inProgress} to go`}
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
          {listed.length > 0 && (
            <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
              {listed.map((item) => (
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
          )}
        </div>
      )}
    </section>
  );
}

/** "1 video", "3 photos and 1 video": what these files are. */
const countFiles = (files: File[]): string =>
  countItems(
    files.map((file) => ({
      contentType: detectType(file.name, file.type) ?? file.type,
    })),
  );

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

const TURNS = [-9, 6, -3, 11, -6];

/** When a batch is in: its photos dropped onto a little pile, and a way to see them. */
function DoneStack(props: { files: Blob[]; added: string }) {
  const { added } = props;
  // Keyed per batch, so the first files are the ones to show.
  const [files] = useState(props.files);
  const [urls, setUrls] = useState<(string | null)[]>([]);
  useEffect(() => {
    const made = files.map((file) => URL.createObjectURL(file));
    setUrls(made);
    return () => made.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);
  return (
    <div className="mt-6 flex flex-col items-center text-center">
      <div className="relative h-32 w-40" aria-hidden="true">
        {files.map((_, i) => (
          <div
            key={i}
            className="absolute top-1/2 left-1/2 -mt-14 -ml-12 w-24 rounded-[3px] border border-line bg-surface p-1.5 pb-5 shadow-md"
            style={
              {
                "--turn": `${TURNS[i]}deg`,
                transform: `rotate(${TURNS[i]}deg)`,
                animation: `settle 0.6s cubic-bezier(0.2,0.8,0.3,1.15) ${i * 0.12}s both`,
              } as CSSProperties
            }
          >
            {urls[i] ? (
              <img
                src={urls[i]!}
                alt=""
                className="aspect-square w-full rounded-[2px] object-cover"
                // No thumbnail, and not something the browser can draw: leave
                // the print blank.
                onError={() =>
                  setUrls((all) => all.map((url, j) => (j === i ? null : url)))
                }
              />
            ) : (
              <div className="aspect-square w-full rounded-[2px] bg-accent-soft" />
            )}
          </div>
        ))}
      </div>
      <p className="mt-4 font-serif text-xl font-medium">
        All done — {added} added
      </p>
      <a href="/" className="mt-1 font-medium text-accent">
        See them in Photos
      </a>
      <a href="/uploads" className="mt-2 text-sm text-fg-muted underline">
        Check them in Your uploads
      </a>
    </div>
  );
}
